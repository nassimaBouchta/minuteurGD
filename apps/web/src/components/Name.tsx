/**
 * A debater or team name, shown exactly as typed and isolated from the text
 * around it, so a Latin name displays correctly on an Arabic screen and the
 * reverse (SPEC.md "Languages").
 */
export function Name({ children }: { children: string }) {
  return <bdi>{children}</bdi>;
}
