import { escapeHtml } from '../lib/dom'
import { expectJson, expectOk, HttpError } from '../lib/net'
import { authFetch, getAuthSnapshot, hasRealmRole } from '../state/auth'

type AdminUser = {
  id: string
  username: string | null
  email: string | null
  firstName: string | null
  lastName: string | null
  enabled: boolean
  realmRoles: string[]
}

type UpdateUserRequest = {
  username?: string | null
  email?: string | null
  firstName?: string | null
  lastName?: string | null
  enabled?: boolean | null
}

type UpdateUserRoleRequest = { role: string }

export function renderUsersView(container: HTMLElement): () => void {
  const state: {
    users: AdminUser[]
    selectedId: string | null
    isLoading: boolean
    error: string | null
    query: string
  } = {
    users: [],
    selectedId: null,
    isLoading: true,
    error: null,
    query: '',
  }

  const setError = (message: string | null) => {
    state.error = message
    render()
  }

  const load = async () => {
    state.isLoading = true
    render()
    try {
      const resp = await authFetch('/api/auth/admin/users')
      const users = await expectJson<AdminUser[]>(resp, 'Users list')
      state.users = users
      state.selectedId = users[0]?.id ?? null
      state.isLoading = false
      render()
    } catch (err) {
      state.isLoading = false
      if (err instanceof HttpError) {
        setError(err.bodyText || err.message)
        return
      }
      setError('Failed to load users')
    }
  }

  const getSelected = (): AdminUser | undefined => state.users.find((u) => u.id === state.selectedId)

  const applyRole = async (userId: string, role: string) => {
    setError(null)
    try {
      const resp = await authFetch(`/api/auth/admin/users/${encodeURIComponent(userId)}/role`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role } satisfies UpdateUserRoleRequest),
      })
      const updated = await expectJson<AdminUser>(resp, 'Update role')
      state.users = state.users.map((u) => (u.id === updated.id ? updated : u))
      render()
    } catch (err) {
      if (err instanceof HttpError) {
        setError(err.bodyText || err.message)
        return
      }
      setError('Failed to update role')
    }
  }

  const saveUser = async (userId: string, update: UpdateUserRequest) => {
    setError(null)
    try {
      const resp = await authFetch(`/api/auth/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(update),
      })
      const updated = await expectJson<AdminUser>(resp, 'Update user')
      state.users = state.users.map((u) => (u.id === updated.id ? updated : u))
      render()
    } catch (err) {
      if (err instanceof HttpError) {
        setError(err.bodyText || err.message)
        return
      }
      setError('Failed to update user')
    }
  }

  const deleteUser = async (userId: string) => {
    setError(null)
    try {
      const resp = await authFetch(`/api/auth/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE' })
      await expectOk(resp, 'Delete user')
      state.users = state.users.filter((u) => u.id !== userId)
      state.selectedId = state.users[0]?.id ?? null
      render()
    } catch (err) {
      if (err instanceof HttpError) {
        setError(err.bodyText || err.message)
        return
      }
      setError('Failed to delete user')
    }
  }

  const render = () => {
    const { accessToken } = getAuthSnapshot()
    if (!accessToken) {
      container.innerHTML = `
        <section class="panel">
          <h1 class="panel__title">Login required</h1>
        </section>
      `
      return
    }
    if (!hasRealmRole('ADMIN')) {
      container.innerHTML = `
        <section class="panel">
          <h1 class="panel__title">Admin role required</h1>
        </section>
      `
      return
    }

    const selected = getSelected()
    const filtered = state.query
      ? state.users.filter((u) => (u.username || '').toLowerCase().includes(state.query.toLowerCase()) || (u.email || '').toLowerCase().includes(state.query.toLowerCase()))
      : state.users

    const rows = filtered
      .map((u) => {
        const isActive = u.id === state.selectedId
        const roles = u.realmRoles?.includes('ADMIN') ? 'ADMIN' : 'USER'
        const label = escapeHtml(u.username || u.email || u.id)
        return `
          <button class="button button--small ${isActive ? 'button--primary' : ''}" type="button" data-action="select" data-id="${escapeHtml(u.id)}">
            ${label} <span class="muted">(${escapeHtml(roles)})</span>
          </button>
        `
      })
      .join('')

    const errorHtml = state.error ? `<div class="alert" role="alert">${escapeHtml(state.error)}</div>` : ''

    container.innerHTML = `
      <section class="panel">
        <h1 class="panel__title">Users</h1>
        <p class="panel__hint">After changing roles, the user may need to logout/login (or refresh token) to see new permissions.</p>

        ${errorHtml}

        <div class="form__grid">
          <label class="field">
            <span class="field__label">Search</span>
            <input class="field__input" name="q" placeholder="username or email" value="${escapeHtml(state.query)}" />
          </label>
        </div>

        <div class="form__grid">
          <div>
            <div class="muted" style="margin-bottom:8px;">All users</div>
            <div style="display:flex;flex-direction:column;gap:8px;max-height:320px;overflow:auto;">
              ${rows || '<div class="muted">No users</div>'}
            </div>
          </div>

          <div>
            <div class="muted" style="margin-bottom:8px;">Selected user</div>
            ${
              selected
                ? `
              <form class="form" data-form="edit">
                <div class="form__grid">
                  <label class="field">
                    <span class="field__label">Username</span>
                    <input class="field__input" name="username" value="${escapeHtml(selected.username || '')}" />
                  </label>
                  <label class="field">
                    <span class="field__label">Email</span>
                    <input class="field__input" name="email" type="email" value="${escapeHtml(selected.email || '')}" />
                  </label>
                  <label class="field">
                    <span class="field__label">First name</span>
                    <input class="field__input" name="firstName" value="${escapeHtml(selected.firstName || '')}" />
                  </label>
                  <label class="field">
                    <span class="field__label">Last name</span>
                    <input class="field__input" name="lastName" value="${escapeHtml(selected.lastName || '')}" />
                  </label>
                  <label class="field">
                    <span class="field__label">Enabled</span>
                    <select class="field__input" name="enabled">
                      <option value="true" ${selected.enabled ? 'selected' : ''}>true</option>
                      <option value="false" ${!selected.enabled ? 'selected' : ''}>false</option>
                    </select>
                  </label>
                  <label class="field">
                    <span class="field__label">Role</span>
                    <select class="field__input" name="role">
                      <option value="USER" ${selected.realmRoles?.includes('ADMIN') ? '' : 'selected'}>USER</option>
                      <option value="ADMIN" ${selected.realmRoles?.includes('ADMIN') ? 'selected' : ''}>ADMIN</option>
                    </select>
                  </label>
                </div>

                <div class="form__actions">
                  <button class="button button--primary" type="submit">Save</button>
                  <button class="button" type="button" data-action="apply-role">Apply role</button>
                  <button class="button button--danger" type="button" data-action="delete-user">Delete</button>
                </div>
              </form>
            `
                : '<div class="muted">Select a user</div>'
            }
          </div>
        </div>

        ${state.isLoading ? '<div class="muted">Loading...</div>' : ''}
      </section>
    `

    const qInput = container.querySelector<HTMLInputElement>('input[name="q"]')
    qInput?.addEventListener('input', () => {
      state.query = qInput.value
      render()
    })

    const selectButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('button[data-action="select"]'))
    for (const btn of selectButtons) {
      btn.addEventListener('click', () => {
        state.selectedId = btn.dataset.id || null
        render()
      })
    }

    const form = container.querySelector<HTMLFormElement>('form[data-form="edit"]')
    const applyRoleButton = container.querySelector<HTMLButtonElement>('button[data-action="apply-role"]')
    const deleteUserButton = container.querySelector<HTMLButtonElement>('button[data-action="delete-user"]')

    const onSubmit = async (e: Event) => {
      e.preventDefault()
      if (!form || !selected) return
      const data = new FormData(form)
      const update: UpdateUserRequest = {
        username: (data.get('username') || '').toString().trim() || null,
        email: (data.get('email') || '').toString().trim() || null,
        firstName: (data.get('firstName') || '').toString().trim() || null,
        lastName: (data.get('lastName') || '').toString().trim() || null,
        enabled: (data.get('enabled') || 'true').toString() === 'true',
      }
      await saveUser(selected.id, update)
    }

    const onApplyRole = async () => {
      if (!form || !selected) return
      const data = new FormData(form)
      const role = (data.get('role') || 'USER').toString()
      await applyRole(selected.id, role)
    }

    const onDelete = async () => {
      if (!selected) return
      const ok = window.confirm(`Delete user ${selected.username || selected.email || selected.id}?`)
      if (!ok) return
      await deleteUser(selected.id)
    }

    form?.addEventListener('submit', onSubmit)
    applyRoleButton?.addEventListener('click', onApplyRole)
    deleteUserButton?.addEventListener('click', onDelete)
  }

  void load()

  return () => {
  }
}
