export type BookingProgressStep = 'uploading' | 'verifying' | 'finalizing';

export type BookingProgressEvent =
  | { type: 'progress'; step: BookingProgressStep; message: string }
  | { type: 'result'; data: unknown }
  | { type: 'error'; message: string; uncertain: boolean };

export type ReportBookingProgress = (step: BookingProgressStep) => void;

export interface BookingProgressResponseOptions {
  uncertainMessage?: string;
  useResponseErrorForServerFailures?: boolean;
}

const STEP_MESSAGES: Record<BookingProgressStep, string> = {
  uploading: 'Uploading receipt...',
  verifying: 'Verifying receipt with AI...',
  finalizing: 'Finalizing booking...',
};

export function createBookingProgressResponse(
  run: (report: ReportBookingProgress) => Promise<Response>,
  options: BookingProgressResponseOptions = {},
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: BookingProgressEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // A disconnected client must not interrupt the booking operation.
        }
      };
      const report: ReportBookingProgress = (step) => {
        send({ type: 'progress', step, message: STEP_MESSAGES[step] });
      };

      void (async () => {
        try {
          const response = await run(report);
          const body = await response.json().catch(() => ({})) as { error?: unknown };
          if (!response.ok) {
            const isServerFailure = response.status >= 500;
            const hasSafeServerMessage = isServerFailure && options.useResponseErrorForServerFailures && typeof body.error === 'string';
            send({
              type: 'error',
              message: isServerFailure && !hasSafeServerMessage
                ? options.uncertainMessage ?? 'We could not confirm the result. Your booking or receipt may already have been received; please contact the studio before trying again.'
                : typeof body.error === 'string' ? body.error : 'We could not complete this request.',
              uncertain: isServerFailure && !hasSafeServerMessage,
            });
          } else {
            send({ type: 'result', data: body });
          }
        } catch {
          send({
            type: 'error',
            message: options.uncertainMessage ?? 'We could not confirm the result. Your booking or receipt may already have been received; please contact the studio before trying again.',
            uncertain: true,
          });
        } finally {
          try {
            controller.close();
          } catch {
            // The reader may already have cancelled the stream.
          }
        }
      })();
    },
  });

  return new Response(stream, {
    headers: {
      'Cache-Control': 'no-cache, no-transform',
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'X-Accel-Buffering': 'no',
    },
  });
}