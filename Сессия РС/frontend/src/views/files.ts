import { escapeHtml, formatBytes, formatDateTime } from '../lib/dom'
import { expectJson, expectOk, HttpError, readTextSafe } from '../lib/net'
import { authFetch, getAuthSnapshot, getCurrentUserLabel, hasRealmRole } from '../state/auth'

type Category = {
  id: string
  name: string
}

type Book = {
  id: string
  title: string
  contentType: string | null
  size: number
  status: string
  createdAt: string
  categoryId: string | null
  categoryName: string | null
}

type ProcessingStatus = {
  id: string
  status: string
}

type StatusFilter = 'ALL' | 'QUEUED' | 'PROCESSING' | 'DONE' | 'FAILED'

type ViewState = {
  categories: Category[]
  books: Book[]
  favorites: Set<string>
  redisStatusById: Map<string, string>
  isLoading: boolean
  error: string | null
  query: string
  selectedCategoryId: string | null
  selectedStatus: StatusFilter
  favoritesOnly: boolean
  uploadOpen: boolean
  categoriesOpen: boolean
}

function isTerminalStatus(status: string): boolean {
  const normalized = (status || '').trim().toUpperCase()
  return normalized === 'DONE' || normalized === 'FAILED'
}

function normalizeDbStatus(value: string | null | undefined): StatusFilter {
  const normalized = (value || '').trim().toUpperCase()
  if (normalized === 'DONE') return 'DONE'
  if (normalized === 'FAILED') return 'FAILED'
  if (normalized === 'PROCESSING') return 'PROCESSING'
  if (normalized === 'QUEUED') return 'QUEUED'
  return 'PROCESSING'
}

function statusBadge(status: StatusFilter): { label: string; tone: 'ok' | 'warn' | 'muted' | 'danger' } {
  switch (status) {
    case 'DONE':
      return { label: 'Қолжетімді', tone: 'ok' }
    case 'FAILED':
      return { label: 'Қате', tone: 'danger' }
    case 'QUEUED':
      return { label: 'Кезекте', tone: 'muted' }
    case 'PROCESSING':
      return { label: 'Өңделуде', tone: 'warn' }
    default:
      return { label: 'Барлығы', tone: 'muted' }
  }
}

function parseFilenameFromContentDisposition(headerValue: string | null): string | null {
  if (!headerValue) return null
  const parts = headerValue.split(';').map((p) => p.trim())
  const filenameStar = parts.find((p) => p.toLowerCase().startsWith('filename*='))
  if (filenameStar) {
    const raw = filenameStar.split('=', 2)[1]?.trim() || ''
    const cleaned = raw.replace(/^UTF-8''/i, '').replace(/^"|"$/g, '')
    try {
      return decodeURIComponent(cleaned)
    } catch {
      return cleaned
    }
  }
  const filename = parts.find((p) => p.toLowerCase().startsWith('filename='))
  if (filename) {
    const raw = filename.split('=', 2)[1]?.trim() || ''
    return raw.replace(/^"|"$/g, '')
  }
  return null
}

function icon(name: 'grid' | 'list' | 'download' | 'trash' | 'star' | 'starFilled' | 'settings'): string {
  const common = 'width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"'
  if (name === 'download') {
    return `<svg ${common}><path d="M12 3v10m0 0 4-4m-4 4-4-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`
  }
  if (name === 'trash') {
    return `<svg ${common}><path d="M9 3h6m-8 4h10m-9 0 .9 14h6.2L17 7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M10 11v7m4-7v7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`
  }
  if (name === 'star') {
    return `<svg ${common}><path d="M12 3.6 14.9 9l5.9.9-4.3 4.2 1 5.9L12 17.7 6.5 20l1-5.9L3.2 9.9 9.1 9 12 3.6Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`
  }
  if (name === 'starFilled') {
    return `<svg ${common}><path d="M12 3.6 14.9 9l5.9.9-4.3 4.2 1 5.9L12 17.7 6.5 20l1-5.9L3.2 9.9 9.1 9 12 3.6Z" fill="currentColor"/></svg>`
  }
  if (name === 'grid') {
    return `<svg ${common}><path d="M4 4h7v7H4V4Zm9 0h7v7h-7V4ZM4 13h7v7H4v-7Zm9 0h7v7h-7v-7Z" fill="currentColor"/></svg>`
  }
  if (name === 'list') {
    return `<svg ${common}><path d="M8 6h13M8 12h13M8 18h13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M3 6h1M3 12h1M3 18h1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`
  }
  return `<svg ${common}><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" stroke="currentColor" stroke-width="1.8"/><path d="M19.4 15a8 8 0 0 0 .1-2l2-1.5-2-3.4-2.4.7a8.3 8.3 0 0 0-1.7-1l-.4-2.5H11l-.4 2.5a8.3 8.3 0 0 0-1.7 1L6.5 8l-2 3.4L6.5 13a8 8 0 0 0 .1 2l-2 1.5 2 3.4 2.4-.7c.5.4 1.1.7 1.7 1l.4 2.5h4l.4-2.5c.6-.3 1.2-.6 1.7-1l2.4.7 2-3.4-2-1.5Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`
}

export function renderFilesView(container: HTMLElement): () => void {
  const state: ViewState = {
    categories: [],
    books: [],
    favorites: new Set<string>(),
    redisStatusById: new Map<string, string>(),
    isLoading: true,
    error: null,
    query: '',
    selectedCategoryId: null,
    selectedStatus: 'ALL',
    favoritesOnly: false,
    uploadOpen: false,
    categoriesOpen: false,
  }

  let pollTimer: number | null = null
  let disposed = false
  let globalSearchTimer: number | null = null

  const setError = (message: string | null) => {
    state.error = message
  }

  const render = () => {
    const { accessToken } = getAuthSnapshot()
    if (!accessToken) {
      container.innerHTML = `
        <section class="panel">
          <h1 class="panel__title">Авторизация керек</h1>
          <p class="panel__hint">Жүйеге кіру үшін алдымен login жасаңыз.</p>
        </section>
      `
      return
    }

    const isAdmin = hasRealmRole('ADMIN')
    const userLabel = escapeHtml(getCurrentUserLabel())

    const filteredByStatus = state.selectedStatus === 'ALL'
      ? state.books
      : state.books.filter((b) => normalizeDbStatus(b.status) === state.selectedStatus)
    const visibleBooks = state.favoritesOnly ? filteredByStatus.filter((b) => state.favorites.has(b.id)) : filteredByStatus

    const totalBooks = state.books.length
    const availableBooks = state.books.filter((b) => normalizeDbStatus(b.status) === 'DONE').length
    const categoriesCount = state.categories.length

    const statsHtml = `
      <div class="stats">
        <div class="stat-card">
          <div class="stat-card__label">Барлық кітаптар</div>
          <div class="stat-card__value">${totalBooks}</div>
          <div class="stat-card__dot stat-card__dot--primary"></div>
        </div>
        <div class="stat-card">
          <div class="stat-card__label">Қолжетімді</div>
          <div class="stat-card__value stat-card__value--ok">${availableBooks}</div>
          <div class="stat-card__dot stat-card__dot--ok"></div>
        </div>
        <div class="stat-card">
          <div class="stat-card__label">Категориялар</div>
          <div class="stat-card__value stat-card__value--primary">${categoriesCount}</div>
          <div class="stat-card__dot stat-card__dot--primary"></div>
        </div>
      </div>
    `

    const categoryOptions = state.categories
      .map((c) => `<option value="${escapeHtml(c.id)}" ${state.selectedCategoryId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`)
      .join('')

    const filterCard = `
      <section class="filters-card">
          <div class="filters-card__head">
          <div class="filters-card__title">
            <span class="filters-card__icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M4 6h16M7 12h10M10 18h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
              </svg>
            </span>
            Сүзгілер
          </div>
          <div class="filters-card__meta">User: <span class="mono">${userLabel}</span></div>
          <div class="filters-card__actions">
            ${isAdmin ? `<button class="icon-btn" type="button" data-action="open-categories" title="Категориялар">${icon('settings')}</button>` : ''}
          </div>
        </div>
        <form class="filters-grid" data-form="filters">
          <label class="field field--inline">
            <span class="field__label">Іздеу</span>
            <input class="field__input" name="q" placeholder="Іздеу..." value="${escapeHtml(state.query)}" />
          </label>
          <label class="field field--inline">
            <span class="field__label">Барлық категориялар</span>
            <select class="field__input" name="categoryId">
              <option value="" ${state.selectedCategoryId ? '' : 'selected'}>Барлық категориялар</option>
              ${categoryOptions}
            </select>
          </label>
          <label class="field field--inline">
            <span class="field__label">Барлық статустар</span>
            <select class="field__input" name="status">
              ${(['ALL', 'QUEUED', 'PROCESSING', 'DONE', 'FAILED'] as const)
                .map((s) => `<option value="${s}" ${state.selectedStatus === s ? 'selected' : ''}>${statusBadge(s).label}</option>`)
                .join('')}
            </select>
          </label>
        </form>
      </section>
    `

    const cards = visibleBooks
      .map((b) => {
        const db = normalizeDbStatus(b.status)
        const redisRaw = state.redisStatusById.get(b.id)
        const statusInfo = statusBadge(db)
        const title = escapeHtml(b.title || b.id)
        const cat = escapeHtml(b.categoryName || 'Категория жоқ')
        const createdAt = escapeHtml(formatDateTime(b.createdAt))
        const size = escapeHtml(formatBytes(b.size))
        const ext = escapeHtml((b.title.split('.').pop() || '').toLowerCase() || 'file')
        const isFav = state.favorites.has(b.id)
        const redisChip = redisRaw ? `<span class="chip chip--muted">Redis: ${escapeHtml(redisRaw)}</span>` : ''

        const actions = isAdmin
          ? `
              <button class="icon-btn icon-btn--danger" type="button" data-action="delete" data-id="${escapeHtml(b.id)}" title="Өшіру">${icon('trash')}</button>
            `
          : `
              <button class="icon-btn ${isFav ? 'icon-btn--fav' : ''}" type="button" data-action="fav" data-id="${escapeHtml(b.id)}" title="Таңдаулы">
                ${isFav ? icon('starFilled') : icon('star')}
              </button>
              <button class="icon-btn" type="button" data-action="download" data-id="${escapeHtml(b.id)}" title="Жүктеу">${icon('download')}</button>
            `

        return `
          <article class="book-card">
            <div class="book-card__top">
              <div class="book-card__title">${title}</div>
              <span class="chip chip--${statusInfo.tone}">${escapeHtml(statusInfo.label)}</span>
            </div>
            <div class="book-card__meta">
              <span class="meta">${ext}</span>
              <span class="meta">${createdAt}</span>
              <span class="meta">${size}</span>
            </div>
            <div class="book-card__footer">
              <span class="chip chip--muted">${cat}</span>
              ${redisChip}
              <div class="book-card__actions">
                ${actions}
              </div>
            </div>
          </article>
        `
      })
      .join('')

    const emptyHtml = `<div class="empty">Табылған кітап жоқ</div>`
    const errorHtml = state.error ? `<div class="alert" role="alert">${escapeHtml(state.error)}</div>` : ''

    const primaryAction = isAdmin
      ? `<button class="button button--primary" type="button" data-action="open-upload">+ Жаңа кітап</button>`
      : `<button class="button" type="button" data-action="toggle-favorites">${state.favoritesOnly ? 'Барлығы' : 'Таңдаулылар'}</button>`

    const uploadModal = `
      <div class="modal" data-modal="upload" ${state.uploadOpen ? '' : 'hidden'}>
        <div class="modal__backdrop" data-action="close-upload"></div>
        <div class="modal__panel">
          <div class="modal__head">
            <div class="modal__title">Жаңа кітап</div>
            <button class="icon-btn" type="button" data-action="close-upload" title="Жабу">✕</button>
          </div>
          <form class="form" data-form="upload">
            <label class="field">
              <span class="field__label">Файл</span>
              <input class="field__input" name="file" type="file" required />
            </label>
            <label class="field">
              <span class="field__label">Категория</span>
              <select class="field__input" name="categoryId">
                <option value="">Категория жоқ</option>
                ${categoryOptions}
              </select>
            </label>
            <button class="button button--primary" type="submit" ${state.isLoading ? 'disabled' : ''}>Жүктеу</button>
            <div class="muted" style="font-size:12px;">Upload → MinIO, task → RabbitMQ, status → Redis/PostgreSQL</div>
          </form>
        </div>
      </div>
    `

    const categoriesModal = `
      <div class="modal" data-modal="categories" ${state.categoriesOpen ? '' : 'hidden'}>
        <div class="modal__backdrop" data-action="close-categories"></div>
        <div class="modal__panel">
          <div class="modal__head">
            <div class="modal__title">Категориялар</div>
            <button class="icon-btn" type="button" data-action="close-categories" title="Жабу">✕</button>
          </div>
          <div class="modal__body">
            <div class="category-list">
              ${state.categories
                .map((c) => {
                  const active = state.selectedCategoryId === c.id
                  return `
                    <button class="cat-pill" type="button" data-action="select-category" data-id="${escapeHtml(c.id)}" data-active="${active ? 'true' : 'false'}">
                      ${escapeHtml(c.name)}
                    </button>
                  `
                })
                .join('')}
            </div>
            <form class="form" data-form="add-category">
              <label class="field">
                <span class="field__label">Жаңа категория</span>
                <input class="field__input" name="name" placeholder="Категория атауы" required />
              </label>
              <div class="form__actions">
                <button class="button button--primary" type="submit">Қосу</button>
                <button class="button" type="button" data-action="rename-category" ${state.selectedCategoryId ? '' : 'disabled'}>Өзгерту</button>
                <button class="button button--danger" type="button" data-action="delete-category" ${state.selectedCategoryId ? '' : 'disabled'}>Өшіру</button>
              </div>
            </form>
          </div>
        </div>
      </div>
    `

    container.innerHTML = `
      <section class="library">
        <header class="library__head">
          <div>
            <div class="library__title-row">
              <div class="library__icon" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M7 4h10a2 2 0 0 1 2 2v13a1 1 0 0 1-1.5.86L12 17l-5.5 2.86A1 1 0 0 1 5 19V6a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
                  <path d="M9 8h6M9 11h6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
                </svg>
              </div>
              <div>
                <h1 class="library__title">Кітапхана</h1>
                <div class="library__crumb">Upload → Process → PostgreSQL</div>
              </div>
            </div>
          </div>
          <div class="library__head-actions">
            ${primaryAction}
            <button class="button" type="button" data-action="refresh" ${state.isLoading ? 'disabled' : ''}>Жаңарту</button>
          </div>
        </header>

        ${statsHtml}
        ${filterCard}

        <div class="library__result">Табылды <b>${visibleBooks.length}</b> кітап</div>
        ${errorHtml}

        <div class="books-grid">
          ${cards || emptyHtml}
        </div>

        ${uploadModal}
        ${categoriesModal}
      </section>
    `
  }

  const refreshCategories = async () => {
    try {
      const response = await authFetch('/api/categories', { method: 'GET' })
      state.categories = await expectJson<Category[]>(response, 'List categories')
    } catch (err) {
      if (err instanceof HttpError) setError(err.bodyText || err.message)
      else setError('Категорияларды жүктеу сәтсіз.')
    }
  }

  const refreshFavorites = async () => {
    if (hasRealmRole('ADMIN')) {
      state.favorites = new Set<string>()
      state.favoritesOnly = false
      return
    }
    try {
      const response = await authFetch('/api/favorites', { method: 'GET' })
      const ids = await expectJson<string[]>(response, 'List favorites')
      state.favorites = new Set(ids)
    } catch {
      // ignore
    }
  }

  const refreshBooks = async () => {
    try {
      const params = new URLSearchParams()
      if (state.query.trim()) params.set('q', state.query.trim())
      if (state.selectedCategoryId) params.set('categoryId', state.selectedCategoryId)
      const url = params.toString() ? `/api/files?${params.toString()}` : '/api/files'
      const response = await authFetch(url, { method: 'GET' })
      state.books = await expectJson<Book[]>(response, 'List books')
    } catch (err) {
      if (err instanceof HttpError) setError(err.bodyText || err.message)
      else setError('Кітаптарды жүктеу сәтсіз.')
    }
  }

  const refreshAll = async () => {
    state.isLoading = true
    setError(null)
    render()
    await refreshCategories()
    await refreshFavorites()
    await refreshBooks()
    state.isLoading = false
    render()
  }

  const pollRedisStatuses = async () => {
    const idsToPoll = state.books
      .filter((f) => !isTerminalStatus(f.status))
      .map((f) => f.id)
      .slice(0, 25)

    if (idsToPoll.length === 0) return
    await Promise.all(
      idsToPoll.map(async (id) => {
        try {
          const response = await authFetch(`/api/process/status/${encodeURIComponent(id)}`, { method: 'GET' })
          const status = await expectJson<ProcessingStatus>(response, 'Read processing status')
          state.redisStatusById.set(id, status.status)
        } catch {
          // ignore transient errors
        }
      }),
    )
    if (!disposed) render()
  }

  const startPolling = () => {
    if (pollTimer != null) return
    pollTimer = window.setInterval(() => void pollRedisStatuses(), 2500)
  }

  const stopPolling = () => {
    if (pollTimer == null) return
    window.clearInterval(pollTimer)
    pollTimer = null
  }

  const uploadFile = async (data: FormData) => {
    const file = data.get('file')
    const categoryId = (data.get('categoryId') || '').toString().trim()
    if (!(file instanceof File) || file.size === 0) {
      setError('Файл таңдаңыз.')
      render()
      return
    }

    state.isLoading = true
    setError(null)
    render()
    try {
      if (!categoryId) data.delete('categoryId')
      const response = await authFetch('/api/files', { method: 'POST', body: data })
      await expectOk(response, 'Upload file')
      state.uploadOpen = false
      await refreshAll()
    } catch (err) {
      if (err instanceof HttpError) setError(err.bodyText || err.message)
      else setError('Upload сәтсіз.')
    } finally {
      state.isLoading = false
      render()
    }
  }

  const deleteBook = async (id: string) => {
    if (!id) return
    const ok = window.confirm('Бұл кітапты өшіру керек пе?')
    if (!ok) return

    state.isLoading = true
    setError(null)
    render()
    try {
      const response = await authFetch(`/api/files/${encodeURIComponent(id)}`, { method: 'DELETE' })
      await expectOk(response, 'Delete book')
      await refreshBooks()
    } catch (err) {
      if (err instanceof HttpError) setError(err.bodyText || err.message)
      else setError('Өшіру сәтсіз.')
    } finally {
      state.isLoading = false
      render()
    }
  }

  const downloadFile = async (id: string) => {
    if (!id) return
    setError(null)
    render()

    try {
      const response = await authFetch(`/api/files/${encodeURIComponent(id)}/download`, { method: 'GET' })
      if (!response.ok) {
        const text = await readTextSafe(response)
        throw new HttpError(`Download failed (${response.status})`, response.status, text)
      }

      const blob = await response.blob()
      const header = response.headers.get('Content-Disposition')
      const filename = parseFilenameFromContentDisposition(header) || state.books.find((f) => f.id === id)?.title || `file-${id}`

      const url = URL.createObjectURL(blob)
      try {
        const a = document.createElement('a')
        a.href = url
        a.download = filename
        document.body.appendChild(a)
        a.click()
        a.remove()
      } finally {
        URL.revokeObjectURL(url)
      }
    } catch (err) {
      if (err instanceof HttpError) setError(err.bodyText || err.message)
      else setError('Жүктеу сәтсіз.')
      render()
    }
  }

  const toggleFavorite = async (id: string) => {
    if (!id) return
    try {
      const isFav = state.favorites.has(id)
      const response = await authFetch(`/api/favorites/${encodeURIComponent(id)}`, {
        method: isFav ? 'DELETE' : 'POST',
      })
      await expectOk(response, isFav ? 'Unfavorite' : 'Favorite')
      if (isFav) state.favorites.delete(id)
      else state.favorites.add(id)
      render()
    } catch {
      // ignore
    }
  }

  const createCategory = async (name: string) => {
    state.isLoading = true
    setError(null)
    render()
    try {
      const response = await authFetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      await expectOk(response, 'Create category')
      await refreshCategories()
    } catch (err) {
      if (err instanceof HttpError) setError(err.bodyText || err.message)
      else setError('Категория қосу сәтсіз.')
    } finally {
      state.isLoading = false
      render()
    }
  }

  const renameCategory = async () => {
    if (!state.selectedCategoryId) return
    const current = state.categories.find((c) => c.id === state.selectedCategoryId)
    const nextName = window.prompt('Жаңа атауы:', current?.name || '')
    if (!nextName || !nextName.trim()) return

    state.isLoading = true
    setError(null)
    render()
    try {
      const response = await authFetch(`/api/categories/${encodeURIComponent(state.selectedCategoryId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: nextName.trim() }),
      })
      await expectOk(response, 'Rename category')
      await refreshCategories()
    } catch (err) {
      if (err instanceof HttpError) setError(err.bodyText || err.message)
      else setError('Категория өзгерту сәтсіз.')
    } finally {
      state.isLoading = false
      render()
    }
  }

  const deleteCategory = async () => {
    if (!state.selectedCategoryId) return
    const current = state.categories.find((c) => c.id === state.selectedCategoryId)
    const ok = window.confirm(`Категорияны өшіру керек пе: ${current?.name || state.selectedCategoryId}?`)
    if (!ok) return

    state.isLoading = true
    setError(null)
    render()
    try {
      const response = await authFetch(`/api/categories/${encodeURIComponent(state.selectedCategoryId)}`, {
        method: 'DELETE',
      })
      await expectOk(response, 'Delete category')
      state.selectedCategoryId = null
      await refreshCategories()
      await refreshBooks()
    } catch (err) {
      if (err instanceof HttpError) setError(err.bodyText || err.message)
      else setError('Категория өшіру сәтсіз.')
    } finally {
      state.isLoading = false
      render()
    }
  }

  const onGlobalSearch = (e: Event) => {
    const custom = e as CustomEvent<string>
    const q = (custom.detail || '').toString()
    state.query = q
    if (globalSearchTimer != null) window.clearTimeout(globalSearchTimer)
    globalSearchTimer = window.setTimeout(() => void refreshBooks(), 250)
    render()
  }

  const onContainerSubmit = (e: Event) => {
    const target = e.target as HTMLElement | null
    if (!(target instanceof HTMLFormElement)) return
    if (target.matches('form[data-form="upload"]')) {
      e.preventDefault()
      void uploadFile(new FormData(target))
      return
    }
    if (target.matches('form[data-form="add-category"]')) {
      e.preventDefault()
      const data = new FormData(target)
      const name = (data.get('name') || '').toString().trim()
      if (!name) return
      target.reset()
      void createCategory(name)
      return
    }
  }

  const onContainerInput = (e: Event) => {
    const el = e.target as HTMLElement | null
    if (!el) return

    if (el instanceof HTMLInputElement && el.name === 'q') {
      state.query = el.value
      if (globalSearchTimer != null) window.clearTimeout(globalSearchTimer)
      globalSearchTimer = window.setTimeout(() => void refreshBooks(), 250)
      render()
      return
    }

    if (el instanceof HTMLSelectElement && el.name === 'categoryId') {
      state.selectedCategoryId = el.value ? el.value : null
      void refreshBooks()
      return
    }

    if (el instanceof HTMLSelectElement && el.name === 'status') {
      state.selectedStatus = (el.value || 'ALL') as StatusFilter
      render()
      return
    }
  }

  const onContainerClick = (e: MouseEvent) => {
    const target = e.target as HTMLElement | null
    if (!target) return
    const actionEl = target.closest<HTMLElement>('[data-action]')
    if (!actionEl) return

    const action = actionEl.dataset.action || ''
    const id = actionEl.getAttribute('data-id') || ''

    if (action === 'refresh') {
      void refreshAll()
      return
    }
    if (action === 'toggle-favorites') {
      state.favoritesOnly = !state.favoritesOnly
      render()
      return
    }
    if (action === 'open-upload') {
      state.uploadOpen = true
      render()
      return
    }
    if (action === 'close-upload') {
      state.uploadOpen = false
      render()
      return
    }
    if (action === 'open-categories') {
      state.categoriesOpen = true
      render()
      return
    }
    if (action === 'close-categories') {
      state.categoriesOpen = false
      render()
      return
    }
    if (action === 'select-category') {
      state.selectedCategoryId = id || null
      void refreshBooks()
      render()
      return
    }
    if (action === 'rename-category') {
      void renameCategory()
      return
    }
    if (action === 'delete-category') {
      void deleteCategory()
      return
    }
    if (action === 'delete') {
      void deleteBook(id)
      return
    }
    if (action === 'download') {
      void downloadFile(id)
      return
    }
    if (action === 'fav') {
      void toggleFavorite(id)
      return
    }
  }

  render()
  container.addEventListener('click', onContainerClick)
  container.addEventListener('submit', onContainerSubmit)
  container.addEventListener('input', onContainerInput)
  window.addEventListener('global-search', onGlobalSearch as EventListener)

  void refreshAll().then(() => startPolling())

  return () => {
    disposed = true
    stopPolling()
    container.removeEventListener('click', onContainerClick)
    container.removeEventListener('submit', onContainerSubmit)
    container.removeEventListener('input', onContainerInput)
    window.removeEventListener('global-search', onGlobalSearch as EventListener)
  }
}
