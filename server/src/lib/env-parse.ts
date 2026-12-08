function requireIntegerText(name: string, raw: string): number {
  if (!/^(0|[1-9]\d*)$/.test(raw)) {
    throw new Error(`${name} 必须是十进制整数，当前值：${raw}`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${name} 超出安全整数范围。`);
  }
  return value;
}

export function parseBoundedIntegerEnv(
  name: string,
  raw: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number
): number {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) {
    return fallback;
  }
  const value = requireIntegerText(name, trimmed);
  if (value < minimum || value > maximum) {
    throw new Error(`${name} 必须在 ${minimum}-${maximum} 之间，当前值：${value}`);
  }
  return value;
}

export function parseDurationEnv(
  name: string,
  raw: string | undefined,
  fallback: string
): string {
  const value = raw?.trim() ?? "";
  if (!value) {
    return fallback;
  }
  const match = /^([1-9]\d*)(s|m|h|d)$/i.exec(value);
  if (!match) {
    throw new Error(`${name} 必须是正整数加 s/m/h/d 的时长（例如 30m、8h），当前值：${value}`);
  }
  const amount = Number(match[1]);
  const unit = match[2]!.toLowerCase();
  const seconds =
    amount * (unit === "s" ? 1 : unit === "m" ? 60 : unit === "h" ? 3_600 : 86_400);
  if (!Number.isSafeInteger(seconds) || seconds < 60 || seconds > 365 * 86_400) {
    throw new Error(`${name} 必须在 60 秒到 365 天之间。`);
  }
  return `${amount}${unit}`;
}

export function parseBooleanEnv(
  name: string,
  raw: string | undefined,
  fallback: boolean
): boolean {
  const value = raw?.trim().toLowerCase() ?? "";
  if (!value) {
    return fallback;
  }
  if (["true", "1", "yes", "on"].includes(value)) {
    return true;
  }
  if (["false", "0", "no", "off"].includes(value)) {
    return false;
  }
  throw new Error(
    `${name} 必须是布尔值（true/false、1/0、yes/no、on/off），当前值：${raw}`
  );
}
