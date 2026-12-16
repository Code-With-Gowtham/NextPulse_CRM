const apiOrigin = window.location.origin
const apiBaseUrl = apiOrigin === 'null' ? '' : `${apiOrigin}/api/v1`
const tokenKey = 'pulsecrm-access-token'

export const apiEnabled = Boolean(apiBaseUrl)

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function request(path, options = {}) {
  if (!apiEnabled) {
    throw new Error('Open the CRM from the backend server at http://127.0.0.1:8000.')
  }

  const headers = new Headers(options.headers)
  if (options.body !== undefined && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }
  const token = sessionStorage.getItem(tokenKey)
  if (token) headers.set('Authorization', `Bearer ${token}`)

  let response
  try {
    response = await fetch(`${apiBaseUrl}${path}`, { ...options, headers })
  } catch (error) {
    throw new Error('Could not reach the CRM API. Check that the backend is running.')
  }

  const data = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) {
    const message = typeof data?.detail === 'string'
      ? data.detail
      : Array.isArray(data?.detail)
        ? data.detail.map((issue) => {
          const field = Array.isArray(issue?.loc)
            ? issue.loc.filter((part) => part !== 'body').join('.')
            : ''
          const detail = typeof issue?.msg === 'string' ? issue.msg : 'Invalid input.'
          return field ? `${field}: ${detail}` : detail
        }).join(' ')
        : `Request failed (${response.status}).`
    if (response.status === 401 && !path.startsWith('/auth/')) {
      sessionStorage.removeItem(tokenKey)
      window.dispatchEvent(new Event('session-expired'))
    }
    throw new ApiError(message, response.status)
  }
  return data
}

export const api = {
  login: (email, password) =>
    request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (name, email, password, organizationName) =>
    request('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password, organizationName }),
    }),
  me: () => request('/auth/me'),
  listCustomers: () => request('/customers'),
  createCustomer: (payload) =>
    request('/customers', { method: 'POST', body: JSON.stringify(payload) }),
  updateCustomer: (id, payload) =>
    request(`/customers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteCustomer: (id) =>
    request(`/customers/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listLeads: () => request('/leads'),
  createLead: (payload) => request('/leads', { method: 'POST', body: JSON.stringify(payload) }),
  updateLead: (id, payload) =>
    request(`/leads/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteLead: (id) => request(`/leads/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listDeals: (params = {}) => {
    const query = new URLSearchParams({ limit: '100', ...params })
    return request(`/deals?${query}`)
  },
  createDeal: (payload) => request('/deals', { method: 'POST', body: JSON.stringify(payload) }),
  updateDeal: (id, payload) =>
    request(`/deals/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteDeal: (id) => request(`/deals/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listUsers: () => request('/users'),
  createUser: (payload) => request('/users', { method: 'POST', body: JSON.stringify(payload) }),
  createInvitation: (payload) =>
    request('/users/invitations', { method: 'POST', body: JSON.stringify(payload) }),
  acceptInvitation: (token, password) =>
    request('/users/invitations/accept', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    }),
  listAssignees: () => request('/users/directory'),
  updateUser: (id, payload) =>
    request(`/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  convertLead: (id, payload = {}) =>
    request(`/leads/${encodeURIComponent(id)}/convert`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listActivities: (params = {}) => {
    const query = new URLSearchParams(params)
    const queryString = query.toString()
    return request(`/activities${queryString ? `?${queryString}` : ''}`)
  },
  createActivity: (payload) =>
    request('/activities', { method: 'POST', body: JSON.stringify(payload) }),
  updateActivity: (id, payload) =>
    request(`/activities/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteActivity: (id) => request(`/activities/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  nextBestActions: () => request('/insights/next-best-actions'),
  chat: (message) =>
    request('/assistant/chat', { method: 'POST', body: JSON.stringify({ message }) }),
  listAuditEvents: () => request('/audit-events?limit=100'),
  importCsv: (type, file) => {
    const body = new FormData()
    body.append('file', file)
    return request(`/imports/${encodeURIComponent(type)}`, { method: 'POST', body })
  },
}

export function saveToken(token) {
  sessionStorage.setItem(tokenKey, token)
}

export function clearToken() {
  sessionStorage.removeItem(tokenKey)
}

export function hasToken() {
  return Boolean(sessionStorage.getItem(tokenKey))
}
