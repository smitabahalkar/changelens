export interface AbortableRequestOptions<T> {
  signal: AbortSignal
  request: () => Promise<T>
  fallbackErrorMessage: string
  onSuccess: (data: T) => void
  onError: (message: string) => void
}

/**
 * Returns true if the request's AbortSignal has already been aborted or if the
 * thrown value is a DOM AbortError.
 */
export function isAbortedRequest(
  signal: AbortSignal,
  error: unknown,
): boolean {
  return (
    signal.aborted ||
    (error instanceof DOMException && error.name === 'AbortError')
  )
}

/**
 * Executes an abortable asynchronous request, ignoring both late resolutions
 * and non-AbortError rejections once `signal.aborted` is true.
 */
export async function executeAbortableRequest<T>({
  signal,
  request,
  fallbackErrorMessage,
  onSuccess,
  onError,
}: AbortableRequestOptions<T>): Promise<void> {
  try {
    const data = await request()
    if (signal.aborted) return
    onSuccess(data)
  } catch (error: unknown) {
    if (isAbortedRequest(signal, error)) {
      return
    }

    const message =
      error instanceof Error && error.message
        ? error.message
        : fallbackErrorMessage

    onError(message)
  }
}
