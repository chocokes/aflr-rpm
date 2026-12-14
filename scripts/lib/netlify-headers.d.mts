export interface HeaderRule { for: string; values: Record<string, string> }
export function readNetlifyHeaders(path?: string): HeaderRule[];
export function headersFor(pathname: string, rules: HeaderRule[]): Record<string, string>;
