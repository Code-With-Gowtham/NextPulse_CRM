import csv
import io

from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.api.deps import CurrentTenantUser, Database
from app.api.helpers import get_active_workspace_member, require_sales_role
from app.core.audit import record_event
from app.models import Customer, Lead
from app.schemas import CustomerCreate, ImportResult, ImportRowError, LeadCreate

router = APIRouter(prefix="/imports", tags=["imports"])
MAX_UPLOAD_BYTES = 5 * 1024 * 1024
MAX_IMPORT_ROWS = 1000


@router.post("/{entity_type}", response_model=ImportResult)
def import_records(
    entity_type: str,
    current: CurrentTenantUser,
    db: Database,
    file: UploadFile = File(...),
) -> ImportResult:
    if entity_type not in {"customers", "leads"}:
        raise HTTPException(status_code=404, detail="Only customer and lead CSV imports are supported.")
    if entity_type == "leads":
        require_sales_role(current.membership.role, "lead")

    content = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="CSV uploads must be 5 MB or smaller.")
    try:
        text = content.decode("utf-8-sig")
        reader = csv.DictReader(io.StringIO(text))
        headers = reader.fieldnames or []
        if not headers:
            raise HTTPException(status_code=422, detail="The CSV file must include a header row.")
        expected = CustomerCreate if entity_type == "customers" else LeadCreate
        model = Customer if entity_type == "customers" else Lead
        required_fields = {"name", "email", "company"}
        missing_fields = required_fields.difference(headers)
        if missing_fields:
            raise HTTPException(
                status_code=422,
                detail=f"CSV is missing required columns: {', '.join(sorted(missing_fields))}.",
            )

        known_emails = {
            email.lower()
            for email in db.scalars(
                select(model.email).where(model.organization_id == current.organization.id)
            )
        }
        seen_emails: set[str] = set()
        errors: list[ImportRowError] = []
        created = 0

        for row_number, raw_row in enumerate(reader, start=2):
            if row_number > MAX_IMPORT_ROWS + 1:
                errors.append(ImportRowError(row=row_number, detail=f"Import is limited to {MAX_IMPORT_ROWS} data rows."))
                break
            row = {
                (key or "").strip(): (value or "").strip()
                for key, value in raw_row.items()
                if key is not None
            }
            row = {key: value for key, value in row.items() if value != ""}
            email = row.get("email", "").lower()
            try:
                parsed = expected.model_validate(row)
                normalized_email = str(parsed.email).lower()
                if normalized_email in known_emails or normalized_email in seen_emails:
                    errors.append(
                        ImportRowError(
                            row=row_number,
                            email=normalized_email,
                            detail="This email already exists in the workspace or this CSV.",
                        )
                    )
                    continue
                owner = get_active_workspace_member(db, current.organization.id, parsed.owner_id)
                values = parsed.model_dump(by_alias=False)
                values["email"] = normalized_email
                if owner is None and "owner_id" in values:
                    values["owner_id"] = None
                if owner:
                    values["assigned_to"] = owner.name
                record = model(organization_id=current.organization.id, **values)
                with db.begin_nested():
                    db.add(record)
                    db.flush()
                    record_event(
                        db,
                        current,
                        "imported",
                        "customer" if entity_type == "customers" else "lead",
                        record.id,
                        {"row": row_number},
                    )
                created += 1
                seen_emails.add(normalized_email)
            except ValidationError as error:
                details = "; ".join(issue["msg"] for issue in error.errors())
                errors.append(ImportRowError(row=row_number, email=email, detail=details))
            except HTTPException as error:
                errors.append(ImportRowError(row=row_number, email=email, detail=str(error.detail)))
            except IntegrityError:
                errors.append(ImportRowError(row=row_number, email=email, detail="This row conflicts with existing workspace data."))

        db.commit()
        return ImportResult(created=created, errors=errors)
    except UnicodeDecodeError as error:
        raise HTTPException(status_code=422, detail="CSV files must be encoded as UTF-8.") from error
    except csv.Error as error:
        raise HTTPException(status_code=422, detail="The CSV file could not be parsed.") from error
