// The downloaded module must use the active plugin's playback clocks,
// frame cap and volume session, even across popout windows.
type Runtime = typeof import("./seasonal-loader").seasonalRuntime;

export let runtime: Runtime;
export function connect(shared: Runtime) {
  runtime = shared;
}
