export const defaultModelId = ''
export const maxMessageLength = 12_000

export function isModelId(value: string) {
  return /^~?[a-zA-Z0-9][a-zA-Z0-9._-]*\/[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,254}$/.test(
    value,
  )
}
