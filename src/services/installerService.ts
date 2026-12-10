import JSZip from 'jszip';

export interface TrustedSigningPublicConfig {
  endpoint?: string;
  codeSigningAccountName?: string;
  certificateProfileName?: string;
  publisherName?: string;
}

export function buildElectronBuilderConfig(updateServerUrl: string, version: string): string {
  return `appId: ua.mil.combat-sortie-center
productName: Координаційний центр супроводу бою
compression: normal
directories:
  output: release
files:
  - dist/**/*
  - electron/**/*
  - package.json
extraMetadata:
  main: electron/main.cjs
  version: "${version}"
win:
  requestedExecutionLevel: asInvoker
  signingHashAlgorithms:
    - sha256
  target:
    - target: nsis
      arch:
        - x64
    - target: zip
      arch:
        - x64
  artifactName: CombatSortieCenter-Setup-\${version}.\${ext}
nsis:
  oneClick: false
  perMachine: false
  allowToChangeInstallationDirectory: true
  createDesktopShortcut: true
  createStartMenuShortcut: true
  shortcutName: Координаційний центр супроводу бою
  runAfterFinish: true
  deleteAppDataOnUninstall: false
  unicode: true
  multiLanguageInstaller: true
  displayLanguageSelector: false
  installerLanguages:
    - uk_UA
  include: build/installer.nsh
publish:
  provider: generic
  url: ${updateServerUrl}
  channel: latest
`;
}

export async function downloadDesktopInstallerKit(
  updateServerUrl: string,
  version: string,
  _signingConfig?: TrustedSigningPublicConfig
): Promise<void> {
  const zip = new JSZip();
  zip.file('electron-builder.yml', buildElectronBuilderConfig(updateServerUrl, version));
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `CombatSortieCenter-UpdateConfig-v${version}.zip`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
