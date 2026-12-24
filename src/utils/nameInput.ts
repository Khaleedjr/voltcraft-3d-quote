export const MAX_NAME_LENGTH = 16

/** Keeps what the sign's script can write, starting with a capital. */
export const cleanName = (value: string): string => {
  const letters = value.replace(/’/g, "'").replace(/[^A-Za-z' -]/g, '').trimStart().slice(0, MAX_NAME_LENGTH)
  return letters.charAt(0).toUpperCase() + letters.slice(1)
}
