export class ApiError extends Error {
  status: number;
  field?: string;
  attemptsLeft?: number;

  constructor(message: string, status: number, field?: string, attemptsLeft?: number) {
    super(message);
    this.status = status;
    this.field = field;
    this.attemptsLeft = attemptsLeft;
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: Record<string, unknown>;
    token?: string | null;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }

  if (!response.ok) {
    const message =
      typeof data['error'] === 'string'
        ? data['error']
        : 'Unable to complete this request. Please try again.';
    throw new ApiError(
      message,
      response.status,
      typeof data['field'] === 'string' ? data['field'] : undefined,
      typeof data['attemptsLeft'] === 'number' ? data['attemptsLeft'] : undefined,
    );
  }

  return data as T;
}
