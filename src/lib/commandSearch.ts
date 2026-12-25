/** The commands that hold every word typed, wherever it stands, in the order given */
export function findCommands(commands: readonly string[], query: string): string[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return commands.filter((command) => {
    const text = command.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
