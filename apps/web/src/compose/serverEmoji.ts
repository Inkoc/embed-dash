import { useQuery } from "@tanstack/react-query";
import { emojiResponseSchema, type EmojiResponse } from "@embed-dash/shared";
import { connectionFailure, failureFrom, type AppError } from "../errors";

/**
 * The custom emoji of every server the bot is in; the server caches the
 * listing for a minute. `enabled` waits until something first needs them.
 */
export function useServerEmoji(enabled = true) {
  return useQuery<EmojiResponse, AppError>({
    queryKey: ["emoji"],
    retry: false,
    staleTime: 60_000,
    enabled,
    queryFn: async () => {
      const response = await fetch("/api/emoji").catch(() => {
        throw connectionFailure("load-emoji");
      });
      if (!response.ok) throw await failureFrom("load-emoji", response);
      return emojiResponseSchema.parse(await response.json());
    },
  });
}
