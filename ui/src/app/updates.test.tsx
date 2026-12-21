import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { resetClient } from "../api/client";
import { createMockServer } from "../mocks/node";
import type { UpdateInfo } from "../shell/shell";
import { App } from "./App";
import { Providers } from "./Providers";
import { createQueryClient } from "./queryClient";

const shell = vi.hoisted(() => ({
  canUpdate: vi.fn(() => true),
  pendingUpdate: vi.fn<() => Promise<UpdateInfo | null>>(() =>
    Promise.resolve(null),
  ),
  checkForUpdate: vi.fn<() => Promise<UpdateInfo>>(),
  installUpdate: vi.fn<() => Promise<undefined>>(() =>
    Promise.resolve(undefined),
  ),
  onUpdateAvailable: vi.fn<
    (handler: (info: UpdateInfo) => void) => Promise<() => void>
  >(() => Promise.resolve(() => undefined)),
}));
vi.mock("../shell/shell", async (original) => ({
  ...(await original<typeof import("../shell/shell")>()),
  ...shell,
}));

const READY: UpdateInfo = {
  state: "available",
  current: "0.1.1",
  version: "0.1.2",
  notes: null,
};
let stop: (() => void) | null = null;

afterEach(() => {
  stop?.();
  stop = null;
  window.location.hash = "";
  localStorage.clear();
  vi.clearAllMocks();
  shell.canUpdate.mockReturnValue(true);
  shell.pendingUpdate.mockResolvedValue(null);
});

function renderApp(hash = "#/") {
  const { server } = createMockServer("default");
  server.listen({ onUnhandledFrame: "error" });
  resetClient();
  window.location.hash = hash;
  const client = createQueryClient();
  const view = render(
    <Providers client={client}>
      <App />
    </Providers>,
  );
  stop = () => {
    view.unmount();
    client.clear();
    server.close();
  };
  return { user: userEvent.setup() };
}

const card = () => screen.findByRole("region", { name: "Update ready" });

describe("updates", () => {
  it("shows a ready update in the side menu and installs it when asked", async () => {
    shell.pendingUpdate.mockResolvedValue(READY);
    const { user } = renderApp();
    const c = await card();
    expect(
      within(c).getByText(/AfterWords 0\.1\.2 is ready to install/),
    ).toBeInTheDocument();
    await user.click(
      within(c).getByRole("button", { name: "Restart and update" }),
    );
    expect(shell.installUpdate).toHaveBeenCalledTimes(1);
  });

  it("hides the card with Later", async () => {
    shell.pendingUpdate.mockResolvedValue(READY);
    const { user } = renderApp();
    await user.click(
      within(await card()).getByRole("button", { name: "Later" }),
    );
    expect(
      screen.queryByRole("region", { name: "Update ready" }),
    ).not.toBeInTheDocument();
  });

  it("shows an update the shell announces while the app is open", async () => {
    let announce: (info: UpdateInfo) => void = () => undefined;
    shell.onUpdateAvailable.mockImplementation((handler) => {
      announce = handler;
      return Promise.resolve(() => undefined);
    });
    renderApp();
    await waitFor(() => expect(shell.onUpdateAvailable).toHaveBeenCalled());
    announce(READY);
    expect(await card()).toBeInTheDocument();
  });

  it("looks for updates from Settings and says what it found", async () => {
    shell.checkForUpdate.mockResolvedValueOnce({
      state: "up_to_date",
      current: "0.1.1",
    });
    shell.checkForUpdate.mockRejectedValueOnce(
      "Could not reach GitHub to look for updates.",
    );
    shell.checkForUpdate.mockResolvedValueOnce(READY);
    const { user } = renderApp("#/settings/updates");
    const s = await screen.findByRole("region", { name: "Updates" });
    const check = within(s).getByRole("button", { name: "Check for updates" });
    await user.click(check);
    expect(
      await within(s).findByText("AfterWords 0.1.1 is the latest version."),
    ).toBeInTheDocument();
    await user.click(check);
    expect(
      await within(s).findByText("Could not reach GitHub to look for updates."),
    ).toBeInTheDocument();
    await user.click(check);
    expect(
      await within(s).findByText(
        "AfterWords 0.1.2 is ready to install. You have 0.1.1.",
      ),
    ).toBeInTheDocument();
    await user.click(
      within(s).getByRole("button", { name: "Restart and update" }),
    );
    expect(shell.installUpdate).toHaveBeenCalledTimes(1);
  });

  it("says a browser tab does not update", async () => {
    shell.canUpdate.mockReturnValue(false);
    renderApp("#/settings/updates");
    const s = await screen.findByRole("region", { name: "Updates" });
    expect(
      within(s).getByText(/this browser tab does not/),
    ).toBeInTheDocument();
    expect(shell.pendingUpdate).not.toHaveBeenCalled();
  });
});
