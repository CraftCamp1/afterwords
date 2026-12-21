import { errorText } from "../../api/errors";
import { Button } from "../../components/Button";
import styles from "../settings/SettingsPage.module.css";
import { useUpdate } from "./useUpdate";

/** The shell answers a failed look with a plain sentence, not an Error. */
const shellErrorText = (error: unknown) =>
  typeof error === "string" ? error : errorText(error);

export function UpdateSettings() {
  const { enabled, info, check, install } = useUpdate();
  return (
    <section
      id="updates"
      className={styles.section}
      aria-labelledby="updates-title"
    >
      <h2 id="updates-title" className={styles.sectionTitle} tabIndex={-1}>
        Updates
      </h2>
      {!enabled ? (
        <p className={styles.sectionText}>
          The desktop app looks for updates; this browser tab does not.
        </p>
      ) : (
        <>
          <p className={styles.sectionText}>
            AfterWords looks for a new version on GitHub once a day and tells
            you when one is ready. Nothing is installed until you choose Restart
            and update.
          </p>
          <div className={styles.formActions}>
            <Button
              variant="secondary"
              aria-disabled={check.isPending}
              onClick={() => !check.isPending && check.mutate()}
            >
              {check.isPending ? "Looking…" : "Check for updates"}
            </Button>
            {info?.state === "available" && (
              <Button
                variant="primary"
                aria-disabled={install.isPending}
                onClick={() => !install.isPending && install.mutate()}
              >
                Restart and update
              </Button>
            )}
          </div>
          <p className={styles.hint} role="status">
            {check.isError
              ? shellErrorText(check.error)
              : info?.state === "available"
                ? `AfterWords ${info.version} is ready to install. You have ${info.current}.`
                : info?.state === "up_to_date"
                  ? `AfterWords ${info.current} is the latest version.`
                  : ""}
          </p>
        </>
      )}
    </section>
  );
}
