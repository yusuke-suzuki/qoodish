export type Problem = {
  type?: string;
  title: string;
  status: number;
  detail: string;
};

export function problemType(messageKey: string): string {
  return `tag:qoodish.com,2026:${messageKey}`;
}
