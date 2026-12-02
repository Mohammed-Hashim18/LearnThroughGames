/**
 * The command line for a restart: the same as this start, minus a pack file (a double click on
 * a .glpack starts the app with it; restarting with it would install it again, wiping its
 * review, and ask "Study it now" again for ever) and minus --background unless asked for.
 */
export function relaunchArgs(argv: readonly string[], quiet: boolean): string[] {
  const args = argv
    .slice(1)
    .filter((a) => a !== '--background' && !a.toLowerCase().endsWith('.glpack'));
  return quiet ? [...args, '--background'] : args;
}
