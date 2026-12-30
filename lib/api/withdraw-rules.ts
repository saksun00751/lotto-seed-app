import { apiGet } from "@/lib/api/client";

interface WithdrawRulesResponse {
  success?: boolean;
  data?: { withdraw_rules?: string | null };
}

// Returns null when the API is unavailable or has no visible content.
export async function getWithdrawRules(lang?: string): Promise<string | null> {
  try {
    const res = await apiGet<WithdrawRulesResponse>("/meta/withdraw-rules", undefined, lang);
    const rules = res?.data?.withdraw_rules;
    if (typeof rules !== "string") return null;

    // Rich-text editors can save markup with nothing in it, e.g. "<p><br></p>"
    const hasMedia = /<(img|video|iframe|table)\b/i.test(rules);
    const text = rules.replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, " ").trim();

    return text || hasMedia ? rules : null;
  } catch {
    return null;
  }
}
