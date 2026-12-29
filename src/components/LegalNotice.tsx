export const UNOFFICIAL_DISCLAIMER =
  'Sidereroll is an unofficial, fan-made tool compatible with fifth edition. It is not affiliated with, endorsed, sponsored, or specifically approved by Wizards of the Coast LLC.';

export function LegalNotice() {
  return (
    <div className="forge-stack gap-2 text-sm forge-muted">
      <p>{UNOFFICIAL_DISCLAIMER}</p>
      <p>
        This work includes material taken from the System Reference Document 5.1 (&ldquo;SRD 5.1&rdquo;) by Wizards of the Coast LLC and available at{' '}
        <a href="https://dnd.wizards.com/resources/systems-reference-document" target="_blank" rel="noreferrer">
          dnd.wizards.com/resources/systems-reference-document
        </a>
        . The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/legalcode" target="_blank" rel="noreferrer">
          creativecommons.org/licenses/by/4.0/legalcode
        </a>
        .
      </p>
      <p>
        This work includes material from the System Reference Document 5.2 (&ldquo;SRD 5.2&rdquo;) by Wizards of the Coast LLC, available at{' '}
        <a href="https://www.dndbeyond.com/srd" target="_blank" rel="noreferrer">
          dndbeyond.com/srd
        </a>
        . The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License, available at{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/legalcode" target="_blank" rel="noreferrer">
          creativecommons.org/licenses/by/4.0/legalcode
        </a>
        .
      </p>
      <p>
        Free5e (optionally synced from <code>Solopass/free5e</code>) is licensed under CC-BY-4.0.
      </p>
      <p>
        <strong>Privacy:</strong> Sidereroll has no accounts, no ads, no analytics, and no tracking cookies. Your characters, maps, and settings stay in your browser&apos;s IndexedDB and localStorage. The site is hosted on GitHub Pages; Free5e auto-sync and custom GitHub packs fetch from GitHub (any optional GitHub token is stored only in your browser and sent only to GitHub). When you choose to use Live Table, WebRTC peer-to-peer connections (and any signaling/STUN/TURN server) may expose IP addresses to the relay and other players at the table. Optional custom audio URLs fetch directly from the host you enter.
      </p>
    </div>
  );
}
