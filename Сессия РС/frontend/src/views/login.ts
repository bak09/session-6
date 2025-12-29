import { escapeHtml } from '../lib/dom'
import { HttpError } from '../lib/net'
import { login } from '../state/auth'

export function renderLoginView(
  container: HTMLElement,
  onSuccess: () => void,
  onGoRegister: () => void,
): () => void {
  container.innerHTML = `
    <section class="auth">
      <div class="auth__brand" aria-hidden="true">
        <div class="auth__logo">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M7 4h10a2 2 0 0 1 2 2v13a1 1 0 0 1-1.5.86L12 17l-5.5 2.86A1 1 0 0 1 5 19V6a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
            <path d="M9 8h6M9 11h6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
          </svg>
        </div>
        <div class="auth__brand-text">
          <div class="auth__title">Digital Library</div>
          <div class="auth__subtitle">Цифрлық кітапхана</div>
        </div>
      </div>

      <div class="auth__card">
        <div class="auth__card-head">
          <h1 class="auth__card-title">Кіру</h1>
          <p class="auth__card-hint">Gateway → Auth → PostgreSQL</p>
        </div>

        <form class="form" data-form="login">
          <label class="field">
            <span class="field__label">Пайдаланушы аты</span>
            <input class="field__input" name="username" autocomplete="username" placeholder="admin" required />
          </label>

          <label class="field">
            <span class="field__label">Құпия сөз</span>
            <input class="field__input" name="password" type="password" autocomplete="current-password" required />
          </label>

          <div class="form__actions auth__actions">
            <button class="button button--primary auth__primary" type="submit">Кіру</button>
            <button class="button auth__secondary" type="button" data-action="go-register">Тіркелу</button>
          </div>

          <div class="alert" data-role="error" hidden></div>
        </form>
      </div>
    </section>
  `

  const form = container.querySelector<HTMLFormElement>('form[data-form="login"]')
  const errorBox = container.querySelector<HTMLDivElement>('div[data-role="error"]')
  const goRegister = container.querySelector<HTMLButtonElement>('button[data-action="go-register"]')

  const setError = (message: string) => {
    if (!errorBox) return
    errorBox.hidden = false
    errorBox.innerHTML = escapeHtml(message)
  }

  const clearError = () => {
    if (!errorBox) return
    errorBox.hidden = true
    errorBox.textContent = ''
  }

  const onSubmit = async (e: Event) => {
    e.preventDefault()
    clearError()

    if (!form) return
    const data = new FormData(form)
    const username = (data.get('username') || '').toString().trim()
    const password = (data.get('password') || '').toString()

    if (!username || !password) {
      setError('Пайдаланушы аты және құпия сөз міндетті.')
      return
    }

    try {
      await login(username, password)
      onSuccess()
    } catch (err) {
      if (err instanceof HttpError) {
        setError(err.bodyText || err.message)
        return
      }
      setError('Кіру сәтсіз. Gateway/Keycloak қолжетімді екенін тексеріңіз.')
    }
  }

  const onClickRegister = () => onGoRegister()

  form?.addEventListener('submit', onSubmit)
  goRegister?.addEventListener('click', onClickRegister)

  return () => {
    form?.removeEventListener('submit', onSubmit)
    goRegister?.removeEventListener('click', onClickRegister)
  }
}
