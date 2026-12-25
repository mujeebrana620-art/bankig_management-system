import { execFile } from 'node:child_process';
import path from 'node:path';

const PYTHON_ENGINE_PATH = path.resolve(process.cwd(), 'python', 'banking_engine.py');

export interface PythonResult<T = Record<string, unknown>> {
  ok: boolean;
  error?: string;
  field?: string;
  message?: string;
  [key: string]: unknown;
  data?: T;
}

/**
 * Execute an action in the real Python 3.11 banking engine (`python/banking_engine.py`).
 * Uses execFile (no shell) and JSON over stdin/stdout so user input is never interpolated
 * into shell commands.
 */
export function runPythonEngine<T extends Record<string, unknown> = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown> = {},
): Promise<T & { ok: boolean; error?: string; field?: string; message?: string }> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'python3',
      [PYTHON_ENGINE_PATH],
      { timeout: 5000, maxBuffer: 5 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          console.error('Python banking engine execution error:', error, stderr);
          reject(new Error('Banking engine could not process the request.'));
          return;
        }
        try {
          const parsed = JSON.parse(stdout) as T & {
            ok: boolean;
            error?: string;
            field?: string;
            message?: string;
          };
          resolve(parsed);
        } catch (parseErr) {
          console.error('Invalid JSON from Python engine:', parseErr, stdout);
          reject(new Error('Banking engine returned an unexpected response.'));
        }
      },
    );

    if (child.stdin) {
      child.stdin.write(JSON.stringify({ action, payload }));
      child.stdin.end();
    } else {
      reject(new Error('Could not communicate with banking engine.'));
    }
  });
}
