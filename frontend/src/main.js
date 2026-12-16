import { api, apiEnabled, clearToken, hasToken, saveToken } from './api.js?v=5'

const root = document.querySelector('#app')
const stageNames = [
  'Qualification',
  'Needs Analysis',
  'Value Proposition',
  'Proposal',
  'Negotiation',
  'Closed Won',
  'Closed Lost',
]
const leadStatuses = ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation', 'Converted', 'Lost']
const roles = ['admin', 'manager', 'sales', 'support']
const roleDescriptions = {
  admin: 'Full workspace access, including team members, roles, and account status.',
  manager: 'Manage customer, lead, and deal records. Team administration is restricted.',
  sales: 'Manage customer, lead, and deal records. Team administration is restricted.',
  support: 'Manage customer records. Leads, deals, and team administration are restricted.',
}
const state = {
  user: null,
  view: 'dashboard',
  loading: false,
  error: '',
  toast: '',
  authMode: 'login',
  modal: null,
  inviteToken: new URLSearchParams(window.location.search).get('invite') || '',
  chatMessages: [],
  chatBusy: false,
  search: '',
  tablePage: 1,
  pageSize: 10,
  sort: {
    leads: { field: 'createdAt', direction: 'desc' },
    customers: { field: 'createdAt', direction: 'desc' },
  },
  filters: { tableSearch: '', status: '', risk: '' },
  data: {
    customers: [],
    leads: [],
    deals: [],
    users: [],
    activities: [],
    assignees: [],
    nextBestActions: [],
    auditEvents: [],
  },
  importResult: null,
  theme: localStorage.getItem('pulsecrm-theme') || 'light',
  mobileNav: false,
  draggingDealId: null,
}

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character])

const firstName = (name = '') => name.trim().split(/\s+/)[0] || 'there'
const hasSalesAccess = () => ['admin', 'manager', 'sales'].includes(state.user?.role)
const money = (amount) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
    .format(Number(amount) || 0)
const shortDate = (value) => {
  if (!value) return '—'
  const parsed = new Date(value)
  return Number.isNaN(parsed.valueOf())
    ? esc(value)
    : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(parsed)
}
const initials = (name = '') =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('') || 'U'
const badge = (text, tone = '') => `<span class="badge ${tone}">${esc(text)}</span>`
const field = (label, name, value = '', options = {}) => `
  <label class="field ${options.wide ? 'field-wide' : ''}">
    <span>${esc(label)}${options.required ? ' <b aria-hidden="true">*</b>' : ''}</span>
    ${options.select
      ? `<select name="${esc(name)}" ${options.required ? 'required' : ''}>
          ${options.select.map((option) => {
            const optionValue = typeof option === 'string' ? option : String(option.value)
            const optionLabel = typeof option === 'string' ? option : option.label
            return `<option value="${esc(optionValue)}" ${String(value ?? '') === optionValue ? 'selected' : ''}>${esc(optionLabel || '—')}</option>`
          }).join('')}
        </select>`
      : options.textarea
        ? `<textarea name="${esc(name)}" rows="${options.rows || 3}" maxlength="${options.maxlength || 5000}">${esc(value)}</textarea>`
        : `<input name="${esc(name)}" type="${options.type || 'text'}" value="${esc(value)}"
            ${options.required ? 'required' : ''} ${options.min !== undefined ? `min="${options.min}"` : ''}
            ${options.max !== undefined ? `max="${options.max}"` : ''} ${options.step !== undefined ? `step="${options.step}"` : ''}
          ${options.minlength ? `minlength="${options.minlength}"` : ''} ${options.maxlength ? `maxlength="${options.maxlength}"` : ''}
            ${options.autocomplete ? `autocomplete="${esc(options.autocomplete)}"` : ''}>`}
  </label>`
const ownerOptions = (record = {}) => [
  {
    value: !record.ownerId && (record.assignedTo || record.owner) ? 'keep' : '',
    label: !record.ownerId && (record.assignedTo || record.owner)
      ? `Keep existing assignment (${record.assignedTo || record.owner})`
      : 'Unassigned',
  },
  ...state.data.assignees.map((member) => ({ value: member.id, label: `${member.name} (${member.role})` })),
]

function showToast(message, type = 'success') {
  state.toast = { message, type }
  renderToast()
  window.clearTimeout(showToast.timeout)
  showToast.timeout = window.setTimeout(() => {
    state.toast = ''
    renderToast()
  }, 3600)
}

function renderToast() {
  const host = document.querySelector('#toast-host')
  if (host) {
    host.innerHTML = state.toast
      ? `<div class="toast ${esc(state.toast.type)}" role="status">${esc(state.toast.message)}</div>`
      : ''
  }
}

function setTheme(theme) {
  state.theme = theme
  localStorage.setItem('pulsecrm-theme', theme)
  document.documentElement.dataset.theme = theme
}

function renderAuth() {
  if (state.inviteToken) return renderInvitationAcceptance()
  const isRegister = state.authMode === 'register'
  root.innerHTML = `
    <main class="auth-shell">
      <section class="auth-brand">
        <a class="brand brand-light" href="#" aria-label="Nextpluse CRM home">
          <span class="brand-mark">N</span><span>Nextpluse<span class="brand-crm"> CRM</span></span>
        </a>
        <div class="auth-pitch">
          <span class="eyebrow eyebrow-light">RELATIONSHIPS, IN FOCUS</span>
          <h1>Make every customer conversation count.</h1>
          <p>Bring your contacts, sales pipeline, and customer context into one calm, clear workspace.</p>
        </div>
        <div class="auth-proof">
          <div class="proof-avatars"><i>AM</i><i>JL</i><i>SK</i><i>+</i></div>
          <span>One workspace for your whole team</span>
        </div>
      </section>
      <section class="auth-panel">
        <div class="auth-form-wrap">
          <div class="mobile-brand"><span class="brand-mark">N</span> Nextpluse CRM</div>
          <span class="eyebrow">${isRegister ? 'GET STARTED' : 'WELCOME BACK'}</span>
          <h2>${isRegister ? 'Create your workspace' : 'Sign in to your workspace'}</h2>
          <p class="muted">${isRegister ? 'Set up your team and start organizing relationships.' : 'Enter your account details to continue.'}</p>
          ${state.error ? `<div class="alert error" role="alert">${esc(state.error)}</div>` : ''}
          ${!apiEnabled ? '<div class="alert warning">Open the CRM from the backend server at <code>http://127.0.0.1:8000</code>.</div>' : ''}
          <form id="auth-form" class="form-stack">
            ${isRegister ? field('Your name', 'name', '', { required: true, maxlength: 120, autocomplete: 'name' }) : ''}
            ${isRegister ? field('Organization', 'organizationName', '', { required: true, maxlength: 160 }) : ''}
            ${field('Work email', 'email', '', { type: 'email', required: true, maxlength: 254, autocomplete: 'username' })}
            ${field('Password', 'password', '', { type: 'password', required: true, maxlength: 128, autocomplete: isRegister ? 'new-password' : 'current-password' })}
            ${isRegister ? '<p class="field-hint">Use at least 12 characters for your password.</p>' : ''}
            <button class="button button-primary button-full" type="submit" ${!apiEnabled ? 'disabled' : ''}>
              ${isRegister ? 'Create workspace' : 'Sign in'} <span aria-hidden="true">→</span>
            </button>
          </form>
          <p class="auth-switch">${isRegister ? 'Already have a workspace?' : 'New to Nextpluse?'}
            <button type="button" class="text-button" data-action="auth-switch">${isRegister ? 'Sign in' : 'Create an account'}</button>
          </p>
          <p class="auth-footnote">Secure, organization-scoped access. Your CRM data stays in your configured database.</p>
        </div>
      </section>
    </main>`
}

function renderInvitationAcceptance() {
  root.innerHTML = `
    <main class="auth-shell">
      <section class="auth-brand"><a class="brand brand-light" href="#"><span class="brand-mark">N</span><span>Nextpluse<span class="brand-crm"> CRM</span></span></a>
        <div class="auth-pitch"><span class="eyebrow eyebrow-light">JOIN YOUR TEAM</span><h1>Your workspace is ready.</h1>
          <p>Set a password to accept your Nextpluse CRM invitation.</p></div></section>
      <section class="auth-panel"><div class="auth-form-wrap"><div class="mobile-brand"><span class="brand-mark">N</span> Nextpluse CRM</div>
        <span class="eyebrow">TEAM INVITATION</span><h2>Finish setting up your account</h2>
        <p class="muted">Choose a password with at least 12 characters. Invitation links can only be used once.</p>
        <div id="invite-error" class="alert error" role="alert" hidden></div>
        <form id="invite-form" class="form-stack">
          ${field('Password', 'password', '', { type: 'password', required: true, minlength: 12, maxlength: 128, autocomplete: 'new-password' })}
          <button class="button button-primary button-full" type="submit">Accept invitation <span aria-hidden="true">→</span></button>
        </form></div></section>
    </main>`
}

function navItem(view, label, icon) {
  const active = state.view === view
  return `<button class="nav-item ${active ? 'active' : ''}" data-action="navigate" data-view="${view}" ${active ? 'aria-current="page"' : ''}>
    <span class="nav-icon" aria-hidden="true">${icon}</span><span>${label}</span>
  </button>`
}

function renderShell() {
  const admin = state.user?.role === 'admin'
  const salesAccess = hasSalesAccess()
  const content = state.loading
    ? '<div class="loading-block"><span class="spinner"></span><span>Loading workspace data…</span></div>'
    : state.error
      ? `<div class="alert error page-error" role="alert">${esc(state.error)} <button class="text-button" data-action="reload">Try again</button></div>`
      : renderPage()

  root.innerHTML = `
    <div class="app-shell ${state.mobileNav ? 'nav-open' : ''}">
      <aside class="sidebar">
        <a class="brand" href="#" data-action="navigate" data-view="dashboard" aria-label="Nextpluse CRM dashboard">
          <span class="brand-mark">N</span><span>Nextpluse<span class="brand-crm"> CRM</span></span>
        </a>
        <div class="workspace-switch"><span class="workspace-avatar">${esc(initials(state.user?.organizationName))}</span>
          <span class="workspace-copy"><strong>${esc(state.user?.organizationName || 'Workspace')}</strong><small>CRM workspace</small></span><span class="workspace-caret">⌄</span>
        </div>
        <nav class="side-nav" aria-label="Main navigation">
          <span class="nav-label">WORKSPACE</span>
          ${navItem('dashboard', 'Overview', '⌂')}
          ${salesAccess ? navItem('leads', 'Leads', '◉') : ''}
          ${navItem('customers', 'Customers', '◎')}
          ${salesAccess ? navItem('deals', 'Deals', '◇') : ''}
          ${navItem('activities', 'Activities', '✓')}
          <span class="nav-label nav-label-spaced">INSIGHTS</span>
          ${navItem('insights', 'Next Best Action', '✦')}
          ${salesAccess ? navItem('reports', 'Reports & export', '▤') : ''}
          ${navItem('assistant', 'CRM assistant', '✧')}
          ${admin ? `<span class="nav-label nav-label-spaced">ADMINISTRATION</span>${navItem('users', 'Team members', '♙')}${navItem('audit', 'Audit history', '▤')}` : ''}
        </nav>
        <div class="sidebar-bottom">
          ${navItem('settings', 'Settings', '⚙')}
          <div class="sidebar-user">
            <span class="user-avatar">${esc(initials(state.user?.name))}</span>
            <span class="user-copy"><strong>${esc(state.user?.name)}</strong><small>${esc(state.user?.role || '')}</small></span>
            <button class="icon-button user-logout" type="button" data-action="logout" aria-label="Sign out" title="Sign out">↗</button>
          </div>
        </div>
      </aside>
      ${state.mobileNav ? '<button class="nav-scrim" data-action="mobile-nav-close" aria-label="Close navigation"></button>' : ''}
      <section class="main-shell">
        <header class="topbar">
          <button class="icon-button menu-toggle" data-action="mobile-nav" aria-label="Open navigation">☰</button>
          <div class="breadcrumb"><span>Workspace</span><b>/</b><strong>${esc(viewTitle(state.view))}</strong></div>
          <div class="topbar-actions">
            <div class="global-search">
              <span aria-hidden="true">⌕</span>
              <input id="global-search" type="search" placeholder="Search leads, customers, deals…" aria-label="Search all CRM records" value="${esc(state.search)}">
              <kbd>⌘ K</kbd>
              <div id="global-results" class="global-results" hidden></div>
            </div>
            <button class="icon-button theme-toggle" data-action="theme" aria-label="Toggle color theme" title="Toggle color theme">${state.theme === 'dark' ? '☼' : '◐'}</button>
            <span class="topbar-avatar" title="${esc(state.user?.name)}">${esc(initials(state.user?.name))}</span>
          </div>
        </header>
        <main class="page-content">
          ${content}
        </main>
      </section>
      ${state.modal ? renderModal() : ''}
      <div id="toast-host" class="toast-host" aria-live="polite"></div>
    </div>`
  renderToast()
  applyTableFilters()
}

function viewTitle(view) {
  return ({
    dashboard: 'Overview',
    leads: 'Leads',
    customers: 'Customers',
    deals: 'Deals',
    reports: 'Reports & export',
    users: 'Team members',
    activities: 'Activities',
    insights: 'Next Best Action',
    assistant: 'CRM assistant',
    audit: 'Audit history',
    settings: 'Settings',
  })[view] || 'Overview'
}

function pageHeader(title, description, action = '') {
  return `<div class="page-heading"><div><span class="eyebrow">NEXTPULSE / ${esc(title).toUpperCase()}</span>
    <h1>${esc(title)}</h1><p>${esc(description)}</p></div>${action ? `<div class="page-actions">${action}</div>` : ''}</div>`
}

function statCard(label, value, note, icon, tone = '') {
  return `<article class="stat-card"><div class="stat-top"><span class="stat-icon ${tone}">${icon}</span><span class="stat-note">${esc(note)}</span></div>
    <p>${esc(label)}</p><strong>${esc(value)}</strong></article>`
}

function renderDashboard() {
  if (!hasSalesAccess()) return renderSupportDashboard()
  const { customers, leads, deals } = state.data
  const openDeals = deals.filter((deal) => !['Closed Won', 'Closed Lost'].includes(deal.stage))
  const pipelineValue = openDeals.reduce((sum, deal) => sum + Number(deal.amount || 0), 0)
  const wonValue = deals.filter((deal) => deal.stage === 'Closed Won').reduce((sum, deal) => sum + Number(deal.amount || 0), 0)
  const qualified = leads.filter((lead) => ['Qualified', 'Proposal', 'Negotiation'].includes(lead.status)).length
  const leadTotal = leads.length
  const conversion = leadTotal ? Math.round((leads.filter((lead) => lead.status === 'Converted').length / leadTotal) * 100) : 0
  const stageTotals = stageNames.map((stage) => ({
    name: stage,
    count: deals.filter((deal) => deal.stage === stage).length,
    amount: deals.filter((deal) => deal.stage === stage).reduce((sum, deal) => sum + Number(deal.amount || 0), 0),
  }))
  const maxAmount = Math.max(1, ...stageTotals.map((item) => item.amount))
  const recent = [...leads].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 5)

  return `
    ${pageHeader(`Good ${greetingTime()}, ${firstName(state.user?.name)}.`, `Here's the latest activity across ${state.user?.organizationName || 'your workspace'}.`,
      '<button class="button button-primary" data-action="create" data-type="lead"><span>＋</span> Add lead</button>')}
    <section class="stats-grid">
      ${statCard('Total customers', customers.length.toLocaleString(), 'In this workspace', '◎', 'mint')}
      ${statCard('Active leads', leads.filter((lead) => !['Converted', 'Lost'].includes(lead.status)).length.toLocaleString(), `${qualified} qualified`, '◉', 'blue')}
      ${statCard('Open pipeline', money(pipelineValue), `${openDeals.length} active deals`, '◇', 'violet')}
      ${statCard('Closed won', money(wonValue), `${conversion}% lead conversion`, '↗', 'amber')}
    </section>
    <section class="dashboard-grid">
      <article class="panel pipeline-panel">
        <div class="panel-heading"><div><h2>Pipeline by stage</h2><p>Deal value currently in each stage</p></div><button class="text-button" data-action="navigate" data-view="deals">View pipeline <span aria-hidden="true">→</span></button></div>
        ${stageTotals.some((item) => item.amount > 0) ? `
          <div class="chart-bars">${stageTotals.map((item, index) => `
            <div class="chart-row"><span class="chart-name">${esc(item.name)}</span><div class="chart-track"><i style="width:${Math.max(item.amount ? 5 : 0, Math.round(item.amount / maxAmount * 100))}%;--bar-color:${chartColors[index]}"></i></div>
              <strong>${money(item.amount)}</strong><small>${item.count}</small></div>`).join('')}</div>
        ` : emptyState('No deals in the pipeline yet', 'Create a deal to see stage values here.', '＋ Add deal', 'create', 'deal')}
      </article>
      <article class="panel conversion-panel">
        <div class="panel-heading"><div><h2>Lead conversion</h2><p>Based on your current lead records</p></div></div>
        <div class="conversion-ring" style="--progress:${conversion * 3.6}deg"><div><strong>${conversion}%</strong><span>converted</span></div></div>
        <div class="conversion-foot"><span>${leads.filter((lead) => lead.status === 'Converted').length} converted</span><span>${leadTotal} total leads</span></div>
        <div class="conversion-detail"><span>Qualified leads</span><strong>${qualified}</strong></div>
      </article>
    </section>
    <section class="panel records-panel">
      <div class="panel-heading"><div><h2>Recent leads</h2><p>Latest records from your sales team</p></div><button class="text-button" data-action="navigate" data-view="leads">All leads <span aria-hidden="true">→</span></button></div>
      ${recent.length ? `<div class="table-wrap"><table><thead><tr><th>Lead</th><th>Company</th><th>Status</th><th>Score</th><th>Expected value</th><th>Created</th></tr></thead><tbody>
      ${recent.map((lead) => `<tr><td><span class="person-cell"><i class="person-avatar">${esc(initials(lead.name))}</i><span><b>${esc(lead.name)}</b><small>${esc(lead.email)}</small></span></span></td><td>${esc(lead.company)}</td><td>${badge(lead.status, statusTone(lead.status))}</td><td><span class="score">${esc(lead.score)}<small>/100</small></span></td><td class="numeric">${money(lead.expectedRevenue)}</td><td>${shortDate(lead.createdAt)}</td></tr>`).join('')}
      </tbody></table></div>` : emptyState('No leads yet', 'Add your first lead to start building your pipeline.', '＋ Add lead', 'create', 'lead')}
    </section>`
}

function renderSupportDashboard() {
  const customers = state.data.customers
  const atRisk = customers.filter((customer) => customer.churnRisk === 'High' || customer.segment === 'At Risk').length
  const highValue = customers.filter((customer) => customer.value === 'High').length
  const positive = customers.filter((customer) => customer.sentiment === 'Positive').length
  const recent = [...customers].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 6)

  return `
    ${pageHeader(`Good ${greetingTime()}, ${firstName(state.user?.name)}.`, `Customer health and follow-up for ${state.user?.organizationName || 'your workspace'}.`,
      '<button class="button button-primary" data-action="create" data-type="customer"><span>＋</span> Add customer</button>')}
    <section class="stats-grid">
      ${statCard('Total customers', customers.length.toLocaleString(), 'In this workspace', '◎', 'mint')}
      ${statCard('At-risk customers', atRisk.toLocaleString(), 'Need closer attention', '!', 'amber')}
      ${statCard('High-value accounts', highValue.toLocaleString(), 'Marked high value', '◇', 'violet')}
      ${statCard('Positive relationships', positive.toLocaleString(), 'Positive sentiment', '↗', 'blue')}
    </section>
    <section class="panel records-panel">
      <div class="panel-heading"><div><h2>Customer overview</h2><p>Customer records available to your support role</p></div>
        <button class="text-button" data-action="navigate" data-view="customers">View customers <span aria-hidden="true">→</span></button></div>
      ${recent.length ? `<div class="table-wrap"><table><thead><tr><th>Customer</th><th>Company</th><th>Segment</th><th>Health</th><th>Lifetime value</th></tr></thead><tbody>
      ${recent.map((customer) => `<tr><td><span class="person-cell"><i class="person-avatar">${esc(initials(customer.name))}</i><span><b>${esc(customer.name)}</b><small>${esc(customer.email)}</small></span></span></td>
        <td>${esc(customer.company)}</td><td>${badge(customer.segment, statusTone(customer.segment))}</td><td>${badge(customer.churnRisk, statusTone(customer.churnRisk))}</td><td class="numeric">${money(customer.totalRevenue)}</td></tr>`).join('')}
      </tbody></table></div>` : emptyState('No customers yet', 'Add a customer to start tracking account health.', '＋ Add customer', 'create', 'customer')}
    </section>`
}

const chartColors = ['#6574f7', '#48a38a', '#8d72d9', '#e3a34f', '#df7c69', '#44a47c', '#9c667f']
function greetingTime() {
  const hour = new Date().getHours()
  return hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'
}
function statusTone(value) {
  if (['Qualified', 'Converted', 'Closed Won', 'Positive', 'active'].includes(value)) return 'green'
  if (['New', 'Contacted', 'Proposal', 'Needs Analysis', 'Qualification'].includes(value)) return 'blue'
  if (['Lost', 'Closed Lost', 'High'].includes(value)) return 'red'
  if (['Negotiation', 'Medium', 'At Risk'].includes(value)) return 'amber'
  return 'neutral'
}

function emptyState(title, description, actionLabel, action, type) {
  return `<div class="empty-state"><span class="empty-icon">✳</span><h3>${esc(title)}</h3><p>${esc(description)}</p>
    ${actionLabel ? `<button class="button button-secondary" data-action="${action}" ${type ? `data-type="${type}"` : ''}>${esc(actionLabel)}</button>` : ''}</div>`
}

function toolbar(searchPlaceholder, filters = '', createType = '') {
  return `<div class="table-toolbar"><label class="table-search"><span aria-hidden="true">⌕</span><input type="search" data-table-search value="${esc(state.filters.tableSearch)}" placeholder="${esc(searchPlaceholder)}" aria-label="${esc(searchPlaceholder)}"></label>
    ${filters}${createType ? `<button class="button button-primary" data-action="create" data-type="${createType}"><span>＋</span> Add ${createType === 'customer' ? 'customer' : createType}</button>` : ''}</div>`
}

function sortedRecords(records, key) {
  const { field, direction } = state.sort[key]
  return [...records].sort((a, b) => {
    const left = a[field] ?? ''
    const right = b[field] ?? ''
    const comparison = typeof left === 'number' || typeof right === 'number'
      ? Number(left) - Number(right)
      : String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: 'base' })
    return comparison * (direction === 'asc' ? 1 : -1)
  })
}

function sortHeader(label, field, type) {
  const sort = state.sort[type]
  const indicator = sort.field === field ? (sort.direction === 'asc' ? '↑' : '↓') : '↕'
  const ariaSort = sort.field === field ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'
  return `<th aria-sort="${ariaSort}"><button class="sort-button" data-action="sort" data-type="${type}" data-field="${field}" aria-label="Sort by ${esc(label)}">${esc(label)} <span aria-hidden="true">${indicator}</span></button></th>`
}

function renderLeads() {
  const leads = sortedRecords(state.data.leads, 'leads')
  const filter = `<label class="select-filter"><span>Status</span><select data-status-filter><option value="">All statuses</option>${leadStatuses.map((status) => `<option ${state.filters.status === status ? 'selected' : ''}>${esc(status)}</option>`).join('')}</select></label>`
  return `${pageHeader('Leads', `${leads.length} leads in your workspace.`,
    '<label class="button button-secondary import-button">Import CSV<input type="file" accept=".csv,text/csv" data-import-csv data-type="leads" aria-label="Import leads from CSV"></label><button class="button button-secondary" data-action="export" data-type="leads">Export CSV</button><button class="button button-primary" data-action="create" data-type="lead">＋ Add lead</button>')}
    ${renderImportResult('leads')}
    <section class="panel records-panel">${toolbar('Search name, company, email…', filter)}
      ${leads.length ? `<div class="table-wrap"><table><thead><tr>${sortHeader('Lead', 'name', 'leads')}${sortHeader('Company', 'company', 'leads')}${sortHeader('Status', 'status', 'leads')}${sortHeader('Score', 'score', 'leads')}${sortHeader('Source', 'source', 'leads')}${sortHeader('Expected value', 'expectedRevenue', 'leads')}${sortHeader('Owner', 'assignedTo', 'leads')}<th class="actions-heading">Actions</th></tr></thead><tbody>
      ${leads.map((lead) => leadRow(lead)).join('')}</tbody></table></div><div class="table-pagination" id="table-pagination"></div>` : emptyState('No leads yet', 'Create a lead to start building your pipeline.')}
    </section>`
}

function leadRow(lead) {
  const temp = Number(lead.score) >= 80 ? 'Hot' : Number(lead.score) >= 50 ? 'Warm' : 'Cold'
  return `<tr data-record-row data-status="${esc(lead.status)}" data-search-text="${esc([lead.name, lead.email, lead.company, lead.source, lead.status, lead.assignedTo].join(' ').toLowerCase())}">
    <td><span class="person-cell"><i class="person-avatar">${esc(initials(lead.name))}</i><span><b>${esc(lead.name)}</b><small>${esc(lead.email)}</small></span></span></td>
    <td><b class="cell-primary">${esc(lead.company)}</b><small class="cell-sub">${esc(lead.industry || '—')}</small></td>
    <td>${badge(lead.status, statusTone(lead.status))}</td>
    <td><span class="score ${temp.toLowerCase()}"><b>${esc(lead.score)}</b><small>/100 · ${temp}</small></span></td>
    <td>${esc(lead.source || '—')}</td><td class="numeric">${money(lead.expectedRevenue)}</td><td>${esc(lead.assignedTo || 'Unassigned')}</td>
    <td class="row-actions">${lead.status !== 'Converted' && lead.status !== 'Lost' ? `<button class="icon-button" data-action="convert-lead" data-id="${esc(lead.id)}" aria-label="Convert ${esc(lead.name)} to customer" title="Convert to customer">↗</button>` : ''}
      <button class="icon-button" data-action="edit" data-type="lead" data-id="${esc(lead.id)}" aria-label="Edit ${esc(lead.name)}">✎</button>
      <button class="icon-button danger-hover" data-action="delete" data-type="lead" data-id="${esc(lead.id)}" aria-label="Delete ${esc(lead.name)}">⌫</button></td></tr>`
}

function renderCustomers() {
  const customers = sortedRecords(state.data.customers, 'customers')
  const filter = `<label class="select-filter"><span>Risk</span><select data-risk-filter><option value="">All risks</option>${['Low', 'Medium', 'High'].map((risk) => `<option ${state.filters.risk === risk ? 'selected' : ''}>${risk}</option>`).join('')}</select></label>`
  return `${pageHeader('Customers', `${customers.length} of ${state.data.customers.length} customer records.`,
    '<label class="button button-secondary import-button">Import CSV<input type="file" accept=".csv,text/csv" data-import-csv data-type="customers" aria-label="Import customers from CSV"></label><button class="button button-secondary" data-action="export" data-type="customers">Export CSV</button><button class="button button-primary" data-action="create" data-type="customer">＋ Add customer</button>')}
    ${renderImportResult('customers')}
    <section class="panel records-panel">${toolbar('Search name, company, email…', filter)}
      ${customers.length ? `<div class="table-wrap"><table><thead><tr>${sortHeader('Customer', 'name', 'customers')}${sortHeader('Company', 'company', 'customers')}${sortHeader('Value', 'value', 'customers')}${sortHeader('Sentiment', 'sentiment', 'customers')}${sortHeader('Churn risk', 'churnRisk', 'customers')}${sortHeader('Total revenue', 'totalRevenue', 'customers')}${sortHeader('Owner', 'assignedTo', 'customers')}<th class="actions-heading">Actions</th></tr></thead><tbody>
      ${customers.map((customer) => `<tr data-record-row data-risk="${esc(customer.churnRisk)}" data-search-text="${esc([customer.name, customer.email, customer.company, customer.industry, customer.location, customer.assignedTo].join(' ').toLowerCase())}">
        <td><span class="person-cell"><i class="person-avatar">${esc(initials(customer.name))}</i><span><b>${esc(customer.name)}</b><small>${esc(customer.email)}</small></span></span></td>
        <td><b class="cell-primary">${esc(customer.company)}</b><small class="cell-sub">${esc(customer.industry || '—')}</small></td>
        <td>${badge(customer.value, statusTone(customer.value))}</td><td>${badge(customer.sentiment, customer.sentiment === 'Negative' ? 'red' : customer.sentiment === 'Positive' ? 'green' : 'neutral')}</td>
        <td>${badge(`${customer.churnRisk} · ${customer.churnProbability}%`, statusTone(customer.churnRisk))}</td><td class="numeric">${money(customer.totalRevenue)}</td><td>${esc(customer.assignedTo || 'Unassigned')}</td>
        <td class="row-actions"><button class="icon-button" data-action="edit" data-type="customer" data-id="${esc(customer.id)}" aria-label="Edit ${esc(customer.name)}">✎</button>
        <button class="icon-button danger-hover" data-action="delete" data-type="customer" data-id="${esc(customer.id)}" aria-label="Delete ${esc(customer.name)}">⌫</button></td></tr>`).join('')}
      </tbody></table></div><div class="table-pagination" id="table-pagination"></div>` : emptyState('No customers yet', 'Create a customer record to start your customer directory.')}
    </section>`
}

function renderDeals() {
  const deals = filterRecords(state.data.deals, ['name', 'stage', 'owner', 'description'])
  const total = deals.reduce((sum, deal) => sum + Number(deal.amount || 0), 0)
  const columns = stageNames.map((stage, index) => {
    const items = deals.filter((deal) => deal.stage === stage)
    return `<section class="kanban-column" data-stage="${esc(stage)}" aria-label="${esc(stage)} stage">
      <header class="kanban-heading"><span class="stage-dot" style="--dot:${chartColors[index]}"></span><b>${esc(stage)}</b><span>${items.length}</span></header>
      <div class="kanban-cards">${items.map((deal) => `<article class="deal-card" draggable="true" data-deal-id="${esc(deal.id)}" data-search-text="${esc([deal.name, deal.stage, deal.owner].join(' ').toLowerCase())}">
        <div class="deal-card-top"><button class="deal-name" data-action="edit" data-type="deal" data-id="${esc(deal.id)}">${esc(deal.name)}</button><button class="icon-button mini" data-action="delete" data-type="deal" data-id="${esc(deal.id)}" aria-label="Delete ${esc(deal.name)}">⋯</button></div>
        <strong class="deal-amount">${money(deal.amount)}</strong><div class="deal-card-meta"><span>${esc(deal.owner || 'Unassigned')}</span><span>${shortDate(deal.closingDate)}</span></div>
        <div class="deal-card-footer"><span>${esc(deal.probability)}% probability</span><select data-deal-stage data-id="${esc(deal.id)}" aria-label="Move ${esc(deal.name)} to stage">${stageNames.map((item) => `<option ${item === deal.stage ? 'selected' : ''}>${esc(item)}</option>`).join('')}</select></div>
      </article>`).join('') || '<p class="column-empty">Drop a deal here</p>'}</div>
    </section>`
  }).join('')
  return `${pageHeader('Deals pipeline', `${deals.length} deals · ${money(total)} total value`,
    '<button class="button button-secondary" data-action="export" data-type="deals">Export CSV</button><button class="button button-primary" data-action="create" data-type="deal">＋ Add deal</button>')}
    <div class="pipeline-tip"><span>↕</span> Drag a card to move it between stages, or use the stage menu on each card.</div>
    <div class="kanban-board">${columns}</div>`
}

function renderUsers() {
  if (state.user?.role !== 'admin') return emptyState('Administrator access required', 'Only workspace administrators can manage team members.')
  const users = state.data.users
  return `${pageHeader('Team members', `${users.length} team member${users.length === 1 ? '' : 's'} in ${state.user?.organizationName || 'your workspace'}.`,
    '<button class="button button-primary" data-action="create" data-type="user"><span>＋</span> Invite member</button>')}
    <section class="team-intro panel"><div class="team-intro-icon" aria-hidden="true">♙</div><div><h2>Invite your team securely</h2><p>Members receive a one-time email link to set their password. Configure SMTP in backend/.env to enable delivery.</p></div></section>
    <section class="panel records-panel"><div class="panel-heading"><div><h2>Your team</h2><p>Access is enforced by the API for every workspace request.</p></div></div>
      ${users.length ? `<div class="table-wrap"><table><thead><tr><th>Member</th><th>Department</th><th>Role</th><th>Status</th><th>Joined</th></tr></thead><tbody>
      ${users.map((user) => `<tr><td><span class="person-cell"><i class="person-avatar">${esc(initials(user.name))}</i><span><b>${esc(user.name)}</b><small>${esc(user.email)}</small></span></span></td>
        <td>${esc(user.department)}</td><td><select class="inline-select" data-user-role data-id="${esc(user.id)}" aria-label="Role for ${esc(user.name)}" title="${esc(roleDescriptions[user.role])}" ${user.id === state.user.id ? 'disabled' : ''}>
          ${roles.map((role) => `<option value="${role}" ${role === user.role ? 'selected' : ''}>${esc(role[0].toUpperCase() + role.slice(1))}</option>`).join('')}</select></td>
        <td><label class="status-toggle"><input type="checkbox" data-user-active data-id="${esc(user.id)}" ${user.status === 'active' ? 'checked' : ''} ${user.id === state.user.id ? 'disabled' : ''}><span>${esc(user.status)}</span></label></td>
        <td>${shortDate(user.joinedAt)}</td></tr>`).join('')}</tbody></table></div>` : emptyState('No team members', 'There are no members in this workspace.')}
    </section>`
}

function renderActivities() {
  const entityOptions = [
    ...state.data.customers.map((item) => ({ value: `customer:${item.id}`, label: `Customer · ${item.name}` })),
    ...state.data.leads.map((item) => ({ value: `lead:${item.id}`, label: `Lead · ${item.name}` })),
    ...state.data.deals.map((item) => ({ value: `deal:${item.id}`, label: `Deal · ${item.name}` })),
  ]
  const assigneeOptions = [
    { value: '', label: 'Unassigned' },
    ...state.data.assignees.map((member) => ({ value: member.id, label: `${member.name} (${member.role})` })),
  ]
  const activities = state.data.activities
  return `${pageHeader('Activities & tasks', 'Keep notes, conversations, meetings, and follow-ups connected to CRM records.')}
    <section class="panel activity-create"><div class="panel-heading"><div><h2>Log an activity</h2><p>Activities are visible to workspace members with access to the related record.</p></div></div>
      ${entityOptions.length ? `<form data-form="activity" class="activity-form">
        ${field('Related record', 'entity', '', { select: entityOptions, required: true })}
        ${field('Activity type', 'kind', 'task', { select: ['task', 'note', 'call', 'email', 'meeting'], required: true })}
        ${field('Title', 'title', '', { required: true, maxlength: 160 })}
        ${field('Due date', 'dueAt', '', { type: 'datetime-local' })}
        ${field('Owner', 'ownerId', '', { select: assigneeOptions })}
        ${field('Notes / details', 'body', '', { textarea: true, wide: true })}
        <div class="activity-form-footer"><span class="form-error" role="alert"></span><button class="button button-primary" type="submit">Save activity</button></div>
      </form>` : emptyState('Add a CRM record first', 'Activities need to be attached to a customer, lead, or deal.')}
    </section>
    <section class="panel records-panel"><div class="panel-heading"><div><h2>Recent activity</h2><p>${activities.length} recent item${activities.length === 1 ? '' : 's'} in your workspace.</p></div></div>
      ${activities.length ? `<div class="activity-list">${activities.map((activity) => `<article class="activity-item ${activity.completed ? 'completed' : ''}">
        <span class="activity-kind">${activity.kind === 'task' ? '✓' : activity.kind === 'call' ? '☎' : activity.kind === 'meeting' ? '◷' : '✎'}</span>
        <div class="activity-copy"><div><b>${esc(activity.title)}</b>${badge(activity.kind, 'blue')}</div><p>${esc(activity.body || 'No details added.')}</p>
          <small>${esc(activity.entityType)} · ${esc(activity.ownerName || activity.createdByName || 'Unassigned')} · ${activity.dueAt ? `Due ${shortDate(activity.dueAt)}` : shortDate(activity.createdAt)}</small></div>
        ${activity.kind === 'task' && !activity.completed ? `<button class="button button-secondary button-small" data-action="complete-activity" data-id="${esc(activity.id)}">Mark done</button>` : ''}
        <button class="icon-button danger-hover" data-action="delete-activity" data-id="${esc(activity.id)}" aria-label="Delete activity">⌫</button>
      </article>`).join('')}</div>` : emptyState('No activities yet', 'Add a note or task to create a shared record of customer work.')}
    </section>`
}

function renderInsights() {
  const actions = state.data.nextBestActions
  const priorityLabels = { high: 'High priority', medium: 'Recommended', low: 'Low priority' }
  return `${pageHeader('Next Best Action', 'Explainable, rule-based suggestions from your workspace data.')}
    <section class="nba-summary panel"><span class="nba-icon">✦</span><div><h2>Turn signals into next steps</h2><p>Suggestions use customer health, lead scores, activity dates, and deal close dates. No external AI service is used.</p></div>
      <button class="button button-secondary" data-action="reload">Refresh suggestions</button></section>
    <section class="nba-grid">${actions.length ? actions.map((action) => `<article class="panel nba-card">
      <div class="nba-card-top">${badge(priorityLabels[action.priority], action.priority === 'high' ? 'red' : 'amber')}<span>${esc(action.entityType)}</span></div>
      <h3>${esc(action.title)}</h3><p class="nba-entity">${esc(action.entityName)}</p><p>${esc(action.reason)}</p>
      <button class="text-button" data-action="open-suggestion" data-type="${esc(action.entityType)}" data-id="${esc(action.entityId)}">Review record <span aria-hidden="true">→</span></button>
    </article>`).join('') : '<div class="panel empty-state"><span class="empty-icon">✦</span><h3>No action needed right now</h3><p>When customer risk, lead intent, or close dates meet a rule, suggestions will appear here.</p></div>'}</section>`
}

function renderAssistant() {
  return `${pageHeader('CRM assistant', 'Ask for workspace summaries and practical next steps. Answers are deterministic and respect your role.')}
    <section class="assistant-shell panel"><div class="assistant-welcome"><span class="assistant-mark">✧</span><div><h2>Your CRM guide</h2><p>Ask about at-risk customers, follow-ups, tasks, leads, or the deal pipeline.</p></div></div>
      <div class="assistant-prompts"><button class="button button-secondary" data-action="chat-prompt" data-message="Which customers are at risk?">At-risk customers</button>
        <button class="button button-secondary" data-action="chat-prompt" data-message="What follow-ups are due?">Due follow-ups</button>
        ${hasSalesAccess() ? '<button class="button button-secondary" data-action="chat-prompt" data-message="Summarize my deal pipeline">Deal pipeline</button><button class="button button-secondary" data-action="chat-prompt" data-message="How many active leads?">Active leads</button>' : ''}
      </div>
      <div class="chat-messages" aria-live="polite">${state.chatMessages.map((item) => `<div class="chat-message ${item.from === 'user' ? 'from-user' : 'from-assistant'}"><span>${item.from === 'user' ? 'You' : 'Nextpluse assistant'}</span><p>${esc(item.text)}</p></div>`).join('') || '<p class="chat-empty">Your conversation will appear here.</p>'}</div>
      <form id="chat-form" class="chat-form"><input name="message" maxlength="500" required placeholder="Ask a question about your CRM…" aria-label="Message the CRM assistant">
        <button class="button button-primary" type="submit" ${state.chatBusy ? 'disabled' : ''}>${state.chatBusy ? 'Thinking…' : 'Send'}</button></form>
    </section>`
}

function renderImportResult(entityType) {
  const result = state.importResult
  if (!result || result.entityType !== entityType) return ''
  return `<section class="panel import-result"><div><b>${result.created} ${entityType} imported</b><span>${result.errors.length} row${result.errors.length === 1 ? '' : 's'} skipped</span></div>
    ${result.errors.length ? `<ul>${result.errors.slice(0, 5).map((error) => `<li>Row ${error.row}${error.email ? ` · ${esc(error.email)}` : ''}: ${esc(error.detail)}</li>`).join('')}</ul>` : '<p>All rows passed validation.</p>'}
  </section>`
}

function renderAudit() {
  if (state.user?.role !== 'admin') return emptyState('Administrator access required', 'Only workspace administrators can view audit history.')
  const events = state.data.auditEvents
  return `${pageHeader('Audit history', 'A workspace-scoped log of important record and team changes.')}
    <section class="panel records-panel"><div class="panel-heading"><div><h2>Recent events</h2><p>Showing up to 100 newest events.</p></div></div>
      ${events.length ? `<div class="table-wrap"><table><thead><tr><th>Event</th><th>Record</th><th>Actor</th><th>Details</th><th>Time</th></tr></thead><tbody>
      ${events.map((event) => `<tr><td>${badge(event.action, 'blue')}</td><td>${esc(event.entityType)} <small class="cell-sub">${esc(event.entityId)}</small></td>
        <td>${esc(event.actorName || 'System')}</td><td>${esc(Object.entries(event.details || {}).map(([key, value]) => `${key}: ${value}`).join(', ') || '—')}</td><td>${shortDate(event.createdAt)}</td></tr>`).join('')}
      </tbody></table></div>` : emptyState('No audit events yet', 'Changes made in this workspace will be recorded here.')}
    </section>`
}

function renderReports() {
  const customers = state.data.customers
  const leads = state.data.leads
  const deals = state.data.deals
  const won = deals.filter((deal) => deal.stage === 'Closed Won')
  const rows = [
    ['Customers', customers.length, money(customers.reduce((sum, item) => sum + Number(item.totalRevenue || 0), 0))],
    ['Leads', leads.length, money(leads.reduce((sum, item) => sum + Number(item.expectedRevenue || 0), 0))],
    ['Open deals', deals.filter((deal) => !['Closed Won', 'Closed Lost'].includes(deal.stage)).length, money(deals.filter((deal) => !['Closed Won', 'Closed Lost'].includes(deal.stage)).reduce((sum, item) => sum + Number(item.amount || 0), 0))],
    ['Won deals', won.length, money(won.reduce((sum, item) => sum + Number(item.amount || 0), 0))],
  ]
  return `${pageHeader('Reports & export', 'Live summaries calculated from CRM records in your workspace.',
    '<button class="button button-primary" data-action="export" data-type="all">Download workspace CSVs</button>')}
    <section class="stats-grid report-stats">${rows.map(([label, count, value], index) => statCard(label, count, `${value} value`, ['◎', '◉', '◇', '↗'][index], ['mint', 'blue', 'violet', 'amber'][index])).join('')}</section>
    <section class="panel"><div class="panel-heading"><div><h2>Data sources</h2><p>Each metric is computed from authenticated API records.</p></div></div>
      <div class="source-list"><div><span class="source-check">✓</span><span><b>Customers</b><small>${customers.length} records loaded from the customers API</small></span><button class="button button-secondary button-small" data-action="export" data-type="customers">Export</button></div>
      <div><span class="source-check">✓</span><span><b>Leads</b><small>${leads.length} records loaded from the leads API</small></span><button class="button button-secondary button-small" data-action="export" data-type="leads">Export</button></div>
      <div><span class="source-check">✓</span><span><b>Deals</b><small>${deals.length} records loaded from the deals API</small></span><button class="button button-secondary button-small" data-action="export" data-type="deals">Export</button></div></div>
      <p class="muted report-note">PDF generation and other report types require corresponding backend reporting endpoints; this page does not fabricate those reports.</p>
    </section>`
}

function renderSettings() {
  const role = state.user?.role || 'support'
  const isAdmin = role === 'admin'
  return `${pageHeader('Settings', 'Your profile, workspace, appearance, and access in one place.')}
    <section class="settings-hero">
      <div class="settings-brand"><span class="brand-mark" aria-hidden="true">N</span><div><span class="eyebrow">WORKSPACE SETTINGS</span><h2>Nextpluse CRM</h2><p>Everything your team needs to keep customer relationships moving.</p></div></div>
      <div class="settings-workspace"><span class="settings-status-dot"></span><span><small>Active workspace</small><strong>${esc(state.user?.organizationName || 'Workspace')}</strong></span></div>
    </section>
    <section class="settings-layout"><article class="panel settings-card"><div class="panel-heading"><div><h2>Your profile</h2><p>Account details for the signed-in member.</p></div></div>
      <div class="profile-block"><span class="profile-avatar">${esc(initials(state.user?.name))}</span><div><h3>${esc(state.user?.name)}</h3><p>${esc(state.user?.email)}</p></div></div>
      <dl class="profile-details"><div><dt>Workspace role</dt><dd>${badge(role[0].toUpperCase() + role.slice(1), 'blue')}</dd></div><div><dt>Organization</dt><dd>${esc(state.user?.organizationName || '')}</dd></div><div><dt>Member since</dt><dd>${shortDate(state.user?.joinedAt)}</dd></div></dl>
    </article><article class="panel settings-card"><div class="panel-heading"><div><h2>Appearance & session</h2><p>Personal settings for this browser.</p></div></div>
      <button class="preference-row" data-action="theme"><span><b>${state.theme === 'dark' ? 'Dark theme' : 'Light theme'}</b><small>Choose the display that works best for you.</small></span><span class="theme-switch ${state.theme === 'dark' ? 'on' : ''}" aria-hidden="true"><i></i></span></button>
      <div class="preference-row static"><span><b>Workspace connection</b><small>Your CRM records sync with this workspace.</small></span><span class="preference-value"><i class="settings-status-dot"></i> Connected</span></div>
      <div class="settings-signout"><div><b>End this session</b><small>Sign out of your Nextpluse account on this browser.</small></div><button class="button button-secondary" data-action="logout">Sign out</button></div>
    </article></section>
    <section class="panel settings-access"><div class="panel-heading"><div><h2>Roles & permissions</h2><p>Your role determines which workspace tools and records you can access.</p></div>
      ${isAdmin ? '<button class="button button-secondary" data-action="navigate" data-view="users">Manage team <span aria-hidden="true">→</span></button>' : ''}</div>
      <div class="role-grid">${roles.map((item) => `<article class="role-card ${role === item ? 'current' : ''}">
        <div class="role-card-top"><span class="role-symbol" aria-hidden="true">${item === 'admin' ? '♛' : item === 'manager' ? '◈' : item === 'sales' ? '↗' : '◎'}</span>
          ${role === item ? '<span class="role-current">Your role</span>' : ''}</div>
        <h3>${esc(item[0].toUpperCase() + item.slice(1))}</h3><p>${esc(roleDescriptions[item])}</p>
      </article>`).join('')}</div>
      ${isAdmin ? '<p class="settings-access-note">Only administrators can add members, change roles, or deactivate team accounts.</p>' : ''}
    </section>`
}

function renderPage() {
  switch (state.view) {
    case 'dashboard': return renderDashboard()
    case 'leads': return renderLeads()
    case 'customers': return renderCustomers()
    case 'deals': return renderDeals()
    case 'users': return renderUsers()
    case 'reports': return renderReports()
    case 'activities': return renderActivities()
    case 'insights': return renderInsights()
    case 'assistant': return renderAssistant()
    case 'audit': return renderAudit()
    case 'settings': return renderSettings()
    default: return renderDashboard()
  }
}

function filterRecords(records, fields) {
  const query = state.search.trim().toLowerCase()
  if (!query) return records
  return records.filter((record) => fields.some((key) => String(record[key] ?? '').toLowerCase().includes(query)))
}

function renderModal() {
  const { type, id } = state.modal
  const record = id ? findRecord(type, id) : {}
  const isEdit = Boolean(id)
  const itemName = type === 'customer' ? 'customer' : type === 'user' ? 'team member' : type
  const title = `${isEdit ? 'Edit' : 'Add'} ${itemName}`
  let fields = ''
  if (type === 'user') {
    fields = [
      field('Full name', 'name', '', { required: true, minlength: 2, maxlength: 120, autocomplete: 'name' }),
      field('Work email', 'email', '', { type: 'email', required: true, maxlength: 254, autocomplete: 'email' }),
      `<p class="field-hint field-wide">We will email a one-time invitation link. SMTP must be configured on the backend to send invitations.</p>`,
      field('Workspace role', 'role', 'sales', { select: roles.map((role) => ({ value: role, label: role[0].toUpperCase() + role.slice(1) })), required: true }),
    ].join('')
  } else if (type === 'lead') {
    fields = [
      field('Name', 'name', record.name, { required: true, maxlength: 120 }),
      field('Email', 'email', record.email, { type: 'email', required: true, maxlength: 254 }),
      field('Company', 'company', record.company, { required: true, maxlength: 160 }),
      field('Phone', 'phone', record.phone, { maxlength: 40 }),
      field('Status', 'status', record.status || 'New', { select: leadStatuses }),
      field('Lead source', 'source', record.source || 'Website', { maxlength: 80 }),
      field('Score (0–100)', 'score', record.score ?? 50, { type: 'number', min: 0, max: 100, required: true }),
      field('Expected revenue', 'expectedRevenue', record.expectedRevenue ?? 0, { type: 'number', min: 0 }),
      field('Owner', 'ownerId', record.ownerId || (!record.ownerId && record.assignedTo ? 'keep' : ''), { select: ownerOptions(record) }),
      field('Location', 'location', record.location, { maxlength: 120 }),
      field('Industry', 'industry', record.industry, { maxlength: 100 }),
      field('Last contacted', 'lastContactedAt', record.lastContactedAt, { type: 'date' }),
      field('Notes', 'notes', record.notes, { textarea: true, wide: true }),
    ].join('')
  } else if (type === 'customer') {
    fields = [
      field('Name', 'name', record.name, { required: true, maxlength: 120 }),
      field('Email', 'email', record.email, { type: 'email', required: true, maxlength: 254 }),
      field('Company', 'company', record.company, { required: true, maxlength: 160 }),
      field('Phone', 'phone', record.phone, { maxlength: 40 }),
      field('Industry', 'industry', record.industry, { maxlength: 100 }),
      field('Location', 'location', record.location, { maxlength: 120 }),
      field('Customer type', 'type', record.type || 'SMB', { select: ['Enterprise', 'SMB', 'Startup'] }),
      field('Value', 'value', record.value || 'Medium', { select: ['High', 'Medium', 'Low'] }),
      field('Segment', 'segment', record.segment || 'New', { select: ['Champion', 'Loyal', 'At Risk', 'Hibernating', 'New'] }),
      field('Churn risk', 'churnRisk', record.churnRisk || 'Low', { select: ['Low', 'Medium', 'High'] }),
      field('Churn probability', 'churnProbability', record.churnProbability ?? 0, { type: 'number', min: 0, max: 100 }),
      field('Total revenue', 'totalRevenue', record.totalRevenue ?? 0, { type: 'number', min: 0 }),
      field('Owner', 'ownerId', record.ownerId || (!record.ownerId && record.assignedTo ? 'keep' : ''), { select: ownerOptions(record) }),
      field('Next follow-up', 'nextFollowUpAt', record.nextFollowUpAt, { type: 'date' }),
    ].join('')
  } else {
    fields = [
      field('Deal name', 'name', record.name, { required: true, maxlength: 160 }),
      field('Amount', 'amount', record.amount ?? 0, { type: 'number', min: 0, step: 0.01, required: true }),
      field('Stage', 'stage', record.stage || 'Qualification', { select: stageNames }),
      field('Probability (%)', 'probability', record.probability ?? 10, { type: 'number', min: 0, max: 100 }),
      field('Expected close', 'closingDate', record.closingDate, { type: 'date' }),
      field('Owner', 'ownerId', record.ownerId || (!record.ownerId && record.owner ? 'keep' : ''), { select: ownerOptions(record) }),
      field('Related customer', 'customerId', record.customerId || '', {
        select: [
          { value: '', label: '— No customer —' },
          ...state.data.customers.map((customer) => ({ value: customer.id, label: customer.name })),
        ],
        wide: true,
      }),
      field('Description', 'description', record.description, { textarea: true, wide: true }),
    ].join('')
  }
  return `<div class="modal-backdrop" data-action="modal-backdrop">
    <section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <header class="modal-header"><div><span class="eyebrow">CRM RECORD</span><h2 id="modal-title">${esc(title)}</h2></div>
        <button class="icon-button" type="button" data-action="modal-close" aria-label="Close dialog">×</button></header>
      <form data-form="${esc(type)}" data-id="${esc(id || '')}">
        <div class="modal-fields">${fields}</div>
        <div class="modal-footer"><span class="form-error" role="alert"></span><button class="button button-secondary" type="button" data-action="modal-close">Cancel</button>
          <button class="button button-primary" type="submit"><span data-submit-label>${isEdit ? 'Save changes' : type === 'user' ? 'Send invitation' : `Create ${itemName}`}</span></button></div>
      </form>
    </section>
  </div>`
}

function findRecord(type, id) {
  const key = type === 'customer' ? 'customers' : `${type}s`
  return state.data[key]?.find((record) => record.id === id) || {}
}

async function loadView(view = state.view) {
  state.view = view
  state.error = ''
  state.loading = true
  renderShell()
  try {
    if (view === 'dashboard' && !hasSalesAccess()) {
      state.data = { ...state.data, customers: await api.listCustomers(), leads: [], deals: [] }
    } else if (view === 'dashboard' || view === 'reports') {
      const [customers, leads, deals] = await Promise.all([
        api.listCustomers(),
        api.listLeads(),
        api.listDeals(),
      ])
      state.data = { ...state.data, customers, leads, deals: deals.items }
    } else if (view === 'customers') {
      const [customers, assignees] = await Promise.all([api.listCustomers(), api.listAssignees()])
      state.data.customers = customers
      state.data.assignees = assignees
    } else if (view === 'leads') {
      const [leads, assignees] = await Promise.all([api.listLeads(), api.listAssignees()])
      state.data.leads = leads
      state.data.assignees = assignees
    } else if (view === 'deals') {
      const [deals, assignees] = await Promise.all([api.listDeals(), api.listAssignees()])
      state.data.deals = deals.items
      state.data.assignees = assignees
      if (!state.data.customers.length) state.data.customers = await api.listCustomers()
    } else if (view === 'users') {
      state.data.users = await api.listUsers()
    } else if (view === 'activities') {
      const tasks = [
        api.listCustomers(),
        api.listAssignees(),
        api.listActivities(),
      ]
      if (hasSalesAccess()) tasks.push(api.listLeads(), api.listDeals())
      const results = await Promise.all(tasks)
      state.data.customers = results[0]
      state.data.assignees = results[1]
      state.data.activities = results[2]
      if (hasSalesAccess()) {
        state.data.leads = results[3]
        state.data.deals = results[4].items
      } else {
        state.data.leads = []
        state.data.deals = []
      }
    } else if (view === 'insights') {
      state.data.nextBestActions = await api.nextBestActions()
    } else if (view === 'audit') {
      state.data.auditEvents = await api.listAuditEvents()
    }
  } catch (error) {
    state.error = error instanceof Error ? error.message : 'Unable to load this page.'
  } finally {
    state.loading = false
    renderShell()
  }
}

function openModal(type, id = '') {
  state.modal = { type, id }
  renderShell()
  document.querySelector('.modal-card input, .modal-card select, .modal-card textarea')?.focus()
}

function closeModal() {
  state.modal = null
  renderShell()
}

function openRecord(type, id) {
  state.view = type === 'customer' ? 'customers' : `${type}s`
  openModal(type, id)
}

async function changeView(view) {
  if ((view === 'users' && state.user?.role !== 'admin') ||
      (view === 'audit' && state.user?.role !== 'admin') ||
      (['leads', 'deals', 'reports'].includes(view) && !hasSalesAccess())) return
  state.mobileNav = false
  state.search = ''
  state.tablePage = 1
  state.filters = { tableSearch: '', status: '', risk: '' }
  await loadView(view)
}

function buildPayload(form) {
  const values = Object.fromEntries(new FormData(form).entries())
  for (const key of ['score', 'expectedRevenue', 'churnProbability', 'totalRevenue', 'probability']) {
    if (key in values) values[key] = Number(values[key] || 0)
  }
  if ('amount' in values) values.amount = Number(values.amount || 0)
  for (const key of ['customerId', 'closingDate', 'ownerId', 'dueAt']) {
    if (key in values && !values[key]) values[key] = null
  }
  if (values.dueAt) values.dueAt = new Date(values.dueAt).toISOString()
  if (values.ownerId === 'keep') delete values.ownerId
  return values
}

async function saveRecord(form) {
  const type = form.dataset.form
  const id = form.dataset.id
  const submitButton = form.querySelector('[type="submit"]')
  const errorHost = form.querySelector('.form-error')
  submitButton.disabled = true
  const submitLabel = submitButton.querySelector('[data-submit-label]')
  if (submitLabel) submitLabel.textContent = 'Saving…'
  errorHost.textContent = ''
  try {
    const payload = buildPayload(form)
    if (type === 'activity') {
      const [entityType, entityId] = payload.entity.split(':')
      delete payload.entity
      payload.entityType = entityType
      payload.entityId = entityId
      await api.createActivity(payload)
    }
    if (type === 'lead') id ? await api.updateLead(id, payload) : await api.createLead(payload)
    if (type === 'customer') id ? await api.updateCustomer(id, payload) : await api.createCustomer(payload)
    if (type === 'deal') id ? await api.updateDeal(id, payload) : await api.createDeal(payload)
    if (type === 'user') await api.createInvitation(payload)
    state.modal = null
    const label = type === 'user' ? 'Invitation' : type === 'customer' ? 'Customer' : type === 'activity' ? 'Activity' : type[0].toUpperCase() + type.slice(1)
    showToast(type === 'user' ? 'Invitation email sent.' : `${label} ${id ? 'updated' : 'created'}.`)
    await loadView(state.view)
  } catch (error) {
    errorHost.textContent = error instanceof Error ? error.message : 'Unable to save this record.'
    submitButton.disabled = false
    if (submitLabel) submitLabel.textContent = id ? 'Save changes' : type === 'user' ? 'Send invitation' : `Create ${type}`
  }
}

async function deleteRecord(type, id) {
  const record = findRecord(type, id)
  const title = record.name || record.company || 'this record'
  if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return
  try {
    if (type === 'lead') await api.deleteLead(id)
    if (type === 'customer') await api.deleteCustomer(id)
    if (type === 'deal') await api.deleteDeal(id)
    showToast(`${type === 'customer' ? 'Customer' : type[0].toUpperCase() + type.slice(1)} deleted.`)
    await loadView(state.view)
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Unable to delete this record.', 'error')
  }
}

async function updateDealStage(id, stage) {
  try {
    await api.updateDeal(id, { stage })
    showToast(`Deal moved to ${stage}.`)
    await loadView('deals')
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Could not move this deal.', 'error')
    await loadView('deals')
  }
}

function exportCsv(type) {
  const selected = type === 'all'
    ? [['customers', state.data.customers], ['leads', state.data.leads], ['deals', state.data.deals]]
    : [[type, state.data[type] || []]]
  for (const [name, rows] of selected) {
    if (!rows.length) {
      showToast(`There are no ${name} to export.`, 'error')
      continue
    }
    const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))]
    const quote = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`
    const content = [headers.map(quote).join(','), ...rows.map((row) => headers.map((header) => quote(row[header])).join(','))].join('\r\n')
    const url = URL.createObjectURL(new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `nextpluse-${name}-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }
  if (selected.some(([, rows]) => rows.length)) showToast('CSV export started.')
}

function renderSearchResults(query) {
  const host = document.querySelector('#global-results')
  if (!host) return
  const term = query.trim().toLowerCase()
  if (!term) {
    host.hidden = true
    return
  }
  const sets = [
    ['lead', state.data.leads],
    ['customer', state.data.customers],
    ['deal', state.data.deals],
  ]
  const results = sets.flatMap(([type, records]) =>
    records.filter((record) => [record.name, record.email, record.company, record.stage].some((value) => String(value || '').toLowerCase().includes(term)))
      .slice(0, 5).map((record) => ({ type, record })),
  ).slice(0, 8)
  host.innerHTML = results.length
    ? results.map(({ type, record }) => `<button class="global-result" data-action="search-result" data-type="${type}" data-id="${esc(record.id)}">
        <i>${type === 'deal' ? '◇' : type === 'lead' ? '◉' : '◎'}</i><span><b>${esc(record.name)}</b><small>${esc(type)} · ${esc(record.company || record.stage || record.email || '')}</small></span></button>`).join('')
    : '<p class="global-no-results">No matching records in loaded data.</p>'
  host.hidden = false
}

function applyTableFilters() {
  const tableQuery = state.filters.tableSearch.trim().toLowerCase()
  const globalQuery = state.search.trim().toLowerCase()
  const rows = [...document.querySelectorAll('[data-record-row]')]
  const filtered = rows.filter((row) => {
    const matchesText =
      (!tableQuery || row.dataset.searchText.includes(tableQuery)) &&
      (!globalQuery || row.dataset.searchText.includes(globalQuery))
    const matchesStatus = !state.filters.status || row.dataset.status === state.filters.status
    const matchesRisk = !state.filters.risk || row.dataset.risk === state.filters.risk
    return matchesText && matchesStatus && matchesRisk
  })
  const pageCount = Math.max(1, Math.ceil(filtered.length / state.pageSize))
  state.tablePage = Math.min(state.tablePage, pageCount)
  const first = (state.tablePage - 1) * state.pageSize
  const visible = new Set(filtered.slice(first, first + state.pageSize))
  rows.forEach((row) => { row.hidden = !visible.has(row) })

  const tableBody = rows[0]?.parentElement
  let emptyRow = tableBody?.querySelector('[data-empty-filter]')
  if (tableBody && rows.length && !filtered.length) {
    if (!emptyRow) {
      emptyRow = document.createElement('tr')
      emptyRow.dataset.emptyFilter = ''
      tableBody.append(emptyRow)
    }
    const columnCount = tableBody.closest('table').querySelectorAll('thead th').length
    emptyRow.innerHTML = `<td class="filter-empty" colspan="${columnCount}">No records match these filters.</td>`
  } else {
    emptyRow?.remove()
  }

  const pagination = document.querySelector('#table-pagination')
  if (pagination) {
    const start = filtered.length ? first + 1 : 0
    const end = Math.min(first + state.pageSize, filtered.length)
    pagination.innerHTML = `<span>Showing ${start}–${end} of ${filtered.length}</span>
      <div><button class="button button-secondary button-small" data-action="table-page" data-direction="-1" ${state.tablePage <= 1 ? 'disabled' : ''}>Previous</button>
      <span class="page-count">Page ${state.tablePage} of ${pageCount}</span>
      <button class="button button-secondary button-small" data-action="table-page" data-direction="1" ${state.tablePage >= pageCount ? 'disabled' : ''}>Next</button></div>`
  }

  document.querySelectorAll('[data-deal-id]').forEach((card) => {
    card.hidden = Boolean(globalQuery) && !card.dataset.searchText.includes(globalQuery)
  })
}

async function signOut() {
  clearToken()
  state.user = null
  state.modal = null
  state.view = 'dashboard'
  state.error = ''
  resetWorkspaceData()
  state.search = ''
  state.filters = { tableSearch: '', status: '', risk: '' }
  renderAuth()
}

function resetWorkspaceData() {
  state.data = {
    customers: [],
    leads: [],
    deals: [],
    users: [],
    activities: [],
    assignees: [],
    nextBestActions: [],
    auditEvents: [],
  }
  state.importResult = null
  state.chatMessages = []
  state.chatBusy = false
}

root.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]')
  if (!button) return
  if (button.tagName === 'A') event.preventDefault()
  const { action, view, type, id, message } = button.dataset
  if (action === 'auth-switch') {
    state.authMode = state.authMode === 'login' ? 'register' : 'login'
    state.error = ''
    renderAuth()
  } else if (action === 'navigate') {
    await changeView(view)
  } else if (action === 'create') {
    openModal(type)
  } else if (action === 'convert-lead') {
    await convertLead(id)
  } else if (action === 'complete-activity') {
    await updateActivityStatus(id, true)
  } else if (action === 'delete-activity') {
    await removeActivity(id)
  } else if (action === 'chat-prompt') {
    await sendChatMessage(message || '')
  } else if (action === 'open-suggestion') {
    await changeView(type === 'customer' ? 'customers' : `${type}s`)
    openModal(type, id)
  } else if (action === 'edit') {
    openRecord(type, id)
  } else if (action === 'delete') {
    await deleteRecord(type, id)
  } else if (action === 'modal-close') {
    closeModal()
  } else if (action === 'modal-backdrop' && event.target === button) {
    closeModal()
  } else if (action === 'logout') {
    await signOut()
  } else if (action === 'theme') {
    setTheme(state.theme === 'light' ? 'dark' : 'light')
    renderShell()
  } else if (action === 'export') {
    exportCsv(type)
  } else if (action === 'sort') {
    const current = state.sort[type]
    state.sort[type] = {
      field: button.dataset.field,
      direction: current.field === button.dataset.field && current.direction === 'asc' ? 'desc' : 'asc',
    }
    renderShell()
  } else if (action === 'table-page') {
    state.tablePage += Number(button.dataset.direction)
    applyTableFilters()
  } else if (action === 'reload') {
    await loadView(state.view)
  } else if (action === 'mobile-nav') {
    state.mobileNav = true
    renderShell()
  } else if (action === 'mobile-nav-close') {
    state.mobileNav = false
    renderShell()
  } else if (action === 'search-result') {
    document.querySelector('#global-results').hidden = true
    state.search = ''
    await changeView(type === 'customer' ? 'customers' : `${type}s`)
    openModal(type, id)
  }
})

root.addEventListener('submit', async (event) => {
  if (event.target.id === 'invite-form') {
    event.preventDefault()
    const form = event.target
    const button = form.querySelector('[type="submit"]')
    const errorHost = document.querySelector('#invite-error')
    errorHost.hidden = true
    button.disabled = true
    try {
      const { password } = Object.fromEntries(new FormData(form).entries())
      const result = await api.acceptInvitation(state.inviteToken, password)
      saveToken(result.accessToken)
      state.user = result.user
      state.inviteToken = ''
      window.history.replaceState({}, '', window.location.pathname)
      await changeView('dashboard')
    } catch (error) {
      errorHost.textContent = error instanceof Error ? error.message : 'Unable to accept this invitation.'
      errorHost.hidden = false
      button.disabled = false
    }
  } else if (event.target.id === 'auth-form') {
    event.preventDefault()
    state.error = ''
    const values = Object.fromEntries(new FormData(event.target).entries())
    const submit = event.target.querySelector('[type="submit"]')
    submit.disabled = true
    submit.innerHTML = '<span class="spinner spinner-small"></span> Connecting…'
    try {
      const result = state.authMode === 'register'
        ? await api.register(values.name, values.email, values.password, values.organizationName)
        : await api.login(values.email, values.password)
      saveToken(result.accessToken)
      state.user = result.user
      state.authMode = 'login'
      state.error = ''
      await changeView('dashboard')
    } catch (error) {
      state.error = error instanceof Error ? error.message : 'Unable to authenticate.'
      renderAuth()
    }
  } else if (event.target.id === 'chat-form') {
    event.preventDefault()
    const form = event.target
    const message = new FormData(form).get('message')
    form.reset()
    await sendChatMessage(String(message || ''))
  } else if (event.target.matches('[data-form]')) {
    event.preventDefault()
    await saveRecord(event.target)
  }
})

root.addEventListener('input', (event) => {
  if (event.target.id === 'global-search') {
    state.search = event.target.value
    renderSearchResults(state.search)
    applyTableFilters()
  } else if (event.target.matches('[data-table-search]')) {
    state.filters.tableSearch = event.target.value
    state.tablePage = 1
    applyTableFilters()
  }
})

root.addEventListener('change', async (event) => {
  if (event.target.matches('[data-import-csv]')) {
    await importCsvFile(event.target)
  } else if (event.target.matches('[data-status-filter], [data-risk-filter]')) {
    if (event.target.matches('[data-status-filter]')) state.filters.status = event.target.value
    if (event.target.matches('[data-risk-filter]')) state.filters.risk = event.target.value
    state.tablePage = 1
    applyTableFilters()
  } else if (event.target.matches('[data-deal-stage]')) {
    await updateDealStage(event.target.dataset.id, event.target.value)
  } else if (event.target.matches('[data-user-role]')) {
    await updateMembership(event.target.dataset.id, { role: event.target.value })
  } else if (event.target.matches('[data-user-active]')) {
    await updateMembership(event.target.dataset.id, { active: event.target.checked })
  }
})

async function updateMembership(id, changes) {
  try {
    await api.updateUser(id, changes)
    showToast('Team member updated.')
    await loadView('users')
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Unable to update this team member.', 'error')
    await loadView('users')
  }
}

async function convertLead(id) {
  const lead = state.data.leads.find((item) => item.id === id)
  if (!lead || !window.confirm(`Convert ${lead.name} into a customer?`)) return
  try {
    await api.convertLead(id)
    showToast('Lead converted to a customer.')
    await loadView('leads')
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Unable to convert this lead.', 'error')
  }
}

async function updateActivityStatus(id, completed) {
  try {
    await api.updateActivity(id, { completed })
    showToast(completed ? 'Task marked complete.' : 'Task reopened.')
    await loadView('activities')
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Unable to update this task.', 'error')
  }
}

async function removeActivity(id) {
  if (!window.confirm('Delete this activity? This cannot be undone.')) return
  try {
    await api.deleteActivity(id)
    showToast('Activity deleted.')
    await loadView('activities')
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Unable to delete this activity.', 'error')
  }
}

async function importCsvFile(input) {
  const file = input.files?.[0]
  if (!file) return
  const entityType = input.dataset.type
  input.disabled = true
  try {
    const result = await api.importCsv(entityType, file)
    state.importResult = { ...result, entityType }
    showToast(`${result.created} ${entityType} imported; ${result.errors.length} rows skipped.`)
    await loadView(entityType)
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Unable to import this CSV.', 'error')
  } finally {
    input.disabled = false
    input.value = ''
  }
}

async function sendChatMessage(message) {
  const text = message.trim()
  if (!text || state.chatBusy) return
  state.chatMessages.push({ from: 'user', text })
  state.chatBusy = true
  renderShell()
  try {
    const response = await api.chat(text)
    state.chatMessages.push({ from: 'assistant', text: response.reply })
  } catch (error) {
    state.chatMessages.push({
      from: 'assistant',
      text: error instanceof Error ? error.message : 'Unable to answer that question.',
    })
  } finally {
    state.chatBusy = false
    renderShell()
    document.querySelector('#chat-form input')?.focus()
  }
}

root.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    document.querySelector('#global-search')?.focus()
  }
  if (event.key === 'Escape' && state.modal) closeModal()
})

root.addEventListener('dragstart', (event) => {
  const card = event.target.closest('[data-deal-id]')
  if (!card) return
  state.draggingDealId = card.dataset.dealId
  event.dataTransfer?.setData('text/plain', state.draggingDealId)
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
})
root.addEventListener('dragover', (event) => {
  if (event.target.closest('.kanban-column')) event.preventDefault()
})
root.addEventListener('drop', async (event) => {
  const column = event.target.closest('.kanban-column')
  if (!column) return
  event.preventDefault()
  const id = event.dataTransfer?.getData('text/plain') || state.draggingDealId
  state.draggingDealId = null
  if (id) await updateDealStage(id, column.dataset.stage)
})
document.addEventListener('click', (event) => {
  if (!event.target.closest('.global-search')) {
    const results = document.querySelector('#global-results')
    if (results) results.hidden = true
  }
})
window.addEventListener('session-expired', () => {
  state.user = null
  resetWorkspaceData()
  state.error = 'Your session expired. Sign in again to continue.'
  renderAuth()
})

async function boot() {
  setTheme(state.theme)
  if (!apiEnabled) {
    state.error = 'Open the CRM from the backend server at http://127.0.0.1:8000.'
    renderAuth()
    return
  }
  if (state.inviteToken) {
    renderAuth()
    return
  }
  if (hasToken()) {
    try {
      state.user = await api.me()
    } catch (error) {
      clearToken()
      state.error = error instanceof Error ? error.message : 'Unable to restore your session.'
    }
  }
  if (state.user) {
    await loadView('dashboard')
  } else {
    renderAuth()
  }
}

boot()
