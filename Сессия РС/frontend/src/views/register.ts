import { escapeHtml } from '../lib/dom'
import { HttpError } from '../lib/net'
import { register } from '../state/auth'

export function renderRegisterView(container: HTMLElement, onGoLogin: () => void): () => void {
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
          <h1 class="auth__card-title">Тіркелу</h1>
          <p class="auth__card-hint">Gateway → Keycloak Admin API → Realm (file-platform)</p>
        </div>

        <form class="form" data-form="register">
          <div class="form__grid">
            <label class="field">
              <span class="field__label">Пайдаланушы аты</span>
              <input class="field__input" name="username" autocomplete="username" required />
            </label>

            <label class="field">
              <span class="field__label">Email</span>
              <input class="field__input" name="email" type="email" autocomplete="email" required />
            </label>

            <label class="field">
              <span class="field__label">Құпия сөз (min 6)</span>
              <input class="field__input" name="password" type="password" autocomplete="new-password" minlength="6" required />
            </label>

            <label class="field">
              <span class="field__label">Аты</span>
              <input class="field__input" name="firstName" autocomplete="given-name" />
            </label>

            <label class="field">
              <span class="field__label">Тегі</span>
              <input class="field__input" name="lastName" autocomplete="family-name" />
            </label>
          </div>

          <div class="form__actions auth__actions">
            <button class="button button--primary auth__primary" type="submit">Тіркелу</button>
            <button class="button auth__secondary" type="button" data-action="go-login">Кіру</button>
          </div>

          <div class="alert" data-role="error" hidden></div>
          <div class="alert alert--success" data-role="success" hidden></div>
        </form>
      </div>
    </section>
  `

  const form = container.querySelector<HTMLFormElement>('form[data-form="register"]')
  const errorBox = container.querySelector<HTMLDivElement>('div[data-role="error"]')
  const successBox = container.querySelector<HTMLDivElement>('div[data-role="success"]')
  const goLogin = container.querySelector<HTMLButtonElement>('button[data-action="go-login"]')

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

  const setSuccess = (message: string) => {
    if (!successBox) return
    successBox.hidden = false
    successBox.innerHTML = escapeHtml(message)
  }

  const clearSuccess = () => {
    if (!successBox) return
    successBox.hidden = true
    successBox.textContent = ''
  }

  const onSubmit = async (e: Event) => {
    e.preventDefault()
    clearError()
    clearSuccess()

    if (!form) return
    const data = new FormData(form)
    const username = (data.get('username') || '').toString().trim()
    const email = (data.get('email') || '').toString().trim()
    const password = (data.get('password') || '').toString()
    const firstName = (data.get('firstName') || '').toString().trim()
    const lastName = (data.get('lastName') || '').toString().trim()

    if (!username || !email || password.length < 6) {
      setError('Username/email міндетті, password кемінде 6 символ болуы керек.')
      return
    }

    try {
      await register({
        username,
        email,
        password,
        firstName: firstName || undefined,
        lastName: lastName || undefined,
      })
      setSuccess('Тіркелу сәтті. Енді Кіру батырмасын басыңыз.')
      form.reset()
    } catch (err) {
      if (err instanceof HttpError) {
        setError(err.bodyText || err.message)
        return
      }
      setError('Тіркелу сәтсіз. Keycloak admin credentials дұрыс па тексеріңіз.')
    }
  }

  const onClickLogin = () => onGoLogin()

  form?.addEventListener('submit', onSubmit)
  goLogin?.addEventListener('click', onClickLogin)

  return () => {
    form?.removeEventListener('submit', onSubmit)
    goLogin?.removeEventListener('click', onClickLogin)
  }
}
