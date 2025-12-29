import './style.css'
import { getAuthSnapshot, getCurrentUserLabel, hasRealmRole, logout } from './state/auth'
import { renderFilesView } from './views/files'
import { renderLoginView } from './views/login'
import { renderRegisterView } from './views/register'
import { renderUsersView } from './views/users'

type Route = 'login' | 'register' | 'files' | 'users'
let teardown: (() => void) | undefined
let shellWired = false

function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '')
  if (raw === 'register') return 'register'
  if (raw === 'files') return 'files'
  if (raw === 'users') return 'users'
  return 'login'
}

function navigate(route: Route) {
  window.location.hash = `#/${route}`
}

function ensureRoute(route: Route) {
  const { accessToken } = getAuthSnapshot()
  if (!accessToken && route !== 'login' && route !== 'register') {
    navigate('login')
    return
  }
  if (accessToken && (route === 'login' || route === 'register')) {
    navigate('files')
  }
  if (accessToken && route === 'users' && !hasRealmRole('ADMIN')) {
    navigate('files')
  }
}

function renderShell() {
  const root = document.querySelector<HTMLDivElement>('#app')
  if (!root) throw new Error('Root element #app not found')

  root.innerHTML = `
    <div class="shell">
      <header class="header">
        <div class="brand" role="banner">
          <div class="brand__logo" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M7 4h10a2 2 0 0 1 2 2v13a1 1 0 0 1-1.5.86L12 17l-5.5 2.86A1 1 0 0 1 5 19V6a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
              <path d="M9 8h6M9 11h6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
            </svg>
          </div>
          <div class="brand__stack">
            <div class="brand__title">Digital Library</div>
            <div class="brand__subtitle">Кітапхана · Keycloak + MinIO + RabbitMQ + Redis + PostgreSQL</div>
          </div>
        </div>

        <div class="header__search" data-role="search">
          <label class="search" aria-label="Іздеу">
            <span class="search__icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16Z" stroke="currentColor" stroke-width="1.8"/>
                <path d="M21 21l-4.3-4.3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
              </svg>
            </span>
            <input class="search__input" type="search" placeholder="Іздеу..." data-action="global-search" />
          </label>
        </div>

        <nav class="nav" aria-label="Main">
          <a class="nav__link" href="#/files" data-route="files">Кітапхана</a>
          <a class="nav__link" href="#/users" data-route="users">Users</a>
          <a class="nav__link" href="#/login" data-route="login">Кіру</a>
          <a class="nav__link" href="#/register" data-route="register">Тіркелу</a>
          <div class="user-chip" data-role="user-chip" hidden>
            <span class="user-chip__dot" aria-hidden="true"></span>
            <span class="user-chip__label" data-role="user-label"></span>
          </div>
          <button class="nav__icon" type="button" data-action="logout" title="Шығу">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M10 7V6a2 2 0 0 1 2-2h7v16h-7a2 2 0 0 1-2-2v-1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
              <path d="M4 12h9m0 0-3-3m3 3-3 3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
        </nav>
      </header>

      <main class="main">
        <div id="view"></div>
      </main>

      <footer class="footer">
        <span>Demo UI (Vite + TypeScript)</span>
      </footer>
    </div>
  `

  if (!shellWired) {
    shellWired = true

    const logoutButton = root.querySelector<HTMLButtonElement>('button[data-action="logout"]')
    logoutButton?.addEventListener('click', async () => {
      await logout()
      const searchInput = document.querySelector<HTMLInputElement>('input[data-action="global-search"]')
      if (searchInput) searchInput.value = ''
      window.dispatchEvent(new CustomEvent<string>('global-search', { detail: '' }))
      navigate('login')
    })

    const searchInput = root.querySelector<HTMLInputElement>('input[data-action="global-search"]')
    searchInput?.addEventListener('input', () => {
      const q = (searchInput.value || '').toString()
      window.dispatchEvent(new CustomEvent<string>('global-search', { detail: q }))
    })
  }

  syncNavAuthVisibility(getAuthSnapshot().accessToken)
}

function syncNavAuthVisibility(accessToken: string | null) {
  const loggedIn = Boolean(accessToken)
  const loginLink = document.querySelector<HTMLAnchorElement>('a[data-route="login"]')
  const registerLink = document.querySelector<HTMLAnchorElement>('a[data-route="register"]')
  const filesLink = document.querySelector<HTMLAnchorElement>('a[data-route="files"]')
  const usersLink = document.querySelector<HTMLAnchorElement>('a[data-route="users"]')
  const logoutButton = document.querySelector<HTMLButtonElement>('button[data-action="logout"]')
  const userChip = document.querySelector<HTMLDivElement>('[data-role="user-chip"]')
  const userLabel = document.querySelector<HTMLSpanElement>('[data-role="user-label"]')
  const searchWrap = document.querySelector<HTMLDivElement>('[data-role="search"]')

  if (loginLink) loginLink.hidden = loggedIn
  if (registerLink) registerLink.hidden = loggedIn
  if (filesLink) filesLink.hidden = !loggedIn
  if (logoutButton) logoutButton.hidden = !loggedIn
  if (usersLink) usersLink.hidden = !loggedIn || !hasRealmRole('ADMIN')
  if (userChip) userChip.hidden = !loggedIn
  if (userLabel) userLabel.textContent = loggedIn ? getCurrentUserLabel() : ''
  if (searchWrap) searchWrap.hidden = !loggedIn
}

async function render() {
  const route = parseRoute(window.location.hash)
  ensureRoute(route)
  document.documentElement.dataset.route = route

  const view = document.querySelector<HTMLDivElement>('#view')
  if (!view) throw new Error('View element #view not found')

  teardown?.()
  teardown = undefined

  const { accessToken } = getAuthSnapshot()
  syncNavAuthVisibility(accessToken)

  const searchWrap = document.querySelector<HTMLDivElement>('[data-role="search"]')
  if (searchWrap) searchWrap.hidden = !accessToken || route !== 'files'

  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('.nav__link'))
  for (const link of links) {
    const linkRoute = link.dataset.route
    const isActive = linkRoute === route
    link.dataset.active = isActive ? 'true' : 'false'
  }

  const logoutButton = document.querySelector<HTMLButtonElement>('button[data-action="logout"]')
  if (logoutButton) logoutButton.disabled = !accessToken

  if (route === 'login') {
    teardown = renderLoginView(view, () => navigate('files'), () => navigate('register'))
    return
  }
  if (route === 'register') {
    teardown = renderRegisterView(view, () => navigate('login'))
    return
  }
  if (route === 'users') {
    teardown = renderUsersView(view)
    return
  }
  teardown = renderFilesView(view)
}

renderShell()
window.addEventListener('hashchange', () => void render())

if (!window.location.hash) {
  const { accessToken } = getAuthSnapshot()
  navigate(accessToken ? 'files' : 'login')
} else {
  void render()
}

