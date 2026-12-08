const SIXTY_FOUR_BIT_ARCHITECTURES = new Set([
  'amd64',
  'x86_64',
  'x64',
  'aarch64',
  'arm64'
])

export function is64BitJavaArchitecture(
  architecture: string | null | undefined
): boolean {
  return SIXTY_FOUR_BIT_ARCHITECTURES.has(
    String(architecture ?? '').trim().toLowerCase()
  )
}
