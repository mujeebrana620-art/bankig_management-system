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

  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError('Network error: could not reach the server. Please try again.', 0);
  }

  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');

  let data: Record<string, unknown> = {};
  if (isJson) {
    try {
      data = (await response.json()) as Record<string, unknown>;
    } catch {
      data = {};
    }
  }

  if (!response.ok) {
    const message =
      typeof data['error'] === 'string'
        ? data['error']
        : !isJson
          ? `Server API unavailable (HTTP ${response.status}). Make sure the full-stack server is running.`
          : `Request failed (HTTP ${response.status}). Please try again.`;
    throw new ApiError(
      message,
      response.status,
      typeof data['field'] === 'string' ? data['field'] : undefined,
      typeof data['attemptsLeft'] === 'number' ? data['attemptsLeft'] : undefined,
    );
  }

  if (!isJson) {
    throw new ApiError(
      'Backend API did not return JSON. Make sure you are opening the full-stack app URL.',
      response.status,
    );
  }

  return data as T;
}
