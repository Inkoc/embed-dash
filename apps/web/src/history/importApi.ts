import { importResultSchema, type ImportResult } from "@embed-dash/shared";
import {
  AppError,
  connectionFailure,
  describeFailure,
  type FailureBody,
} from "../errors";

/** A message that couldn't be opened, with the parts of it the editor would lose when that is the reason. */
export class ImportFailure extends AppError {
  constructor(
    error: AppError,
    readonly reasons: string[] = [],
  ) {
    super(error.message, error.detail, error.code, error.reason);
  }
}

/** Asks the server to check a link or pair of IDs and file the message in History. */
export async function openMessage(
  reference: string,
  csrfToken: string,
): Promise<ImportResult> {
  let response: Response;
  try {
    response = await fetch("/api/messages/import", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-csrf-token": csrfToken,
      },
      body: JSON.stringify({ reference }),
    });
  } catch {
    throw connectionFailure("import-message");
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as
      (FailureBody & { reasons?: unknown }) | null;
    throw new ImportFailure(
      describeFailure("import-message", response.status, body),
      Array.isArray(body?.reasons)
        ? body.reasons.filter((r): r is string => typeof r === "string")
        : [],
    );
  }
  return importResultSchema.parse(await response.json());
}
