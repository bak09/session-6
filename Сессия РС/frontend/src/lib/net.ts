export class HttpError extends Error {
  public readonly status: number
  public readonly bodyText: string

  public constructor(message: string, status: number, bodyText: string) {
    super(message)
    this.status = status
    this.bodyText = bodyText
  }
}

export async function readTextSafe(response: Response): Promise<string> {
  try {
    return await response.text()
  } catch {
    return ''
  }
}

export async function expectOk(response: Response, context: string): Promise<void> {
  if (response.ok) return
  const bodyText = await readTextSafe(response)
  throw new HttpError(`${context} failed (${response.status})`, response.status, bodyText)
}

export async function expectJson<T>(response: Response, context: string): Promise<T> {
  if (!response.ok) {
    const bodyText = await readTextSafe(response)
    throw new HttpError(`${context} failed (${response.status})`, response.status, bodyText)
  }
  return (await response.json()) as T
}

