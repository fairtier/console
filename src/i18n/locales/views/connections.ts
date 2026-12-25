// Copy for workspace-level Connections (the "connect Google once" entity on
// the Integrations page, plus the pipeline wizard's connection picker).
// Deliberately its own `connections` namespace: `catalog.connection.*` already
// means the Lakekeeper/DuckFlight endpoint details on the Catalog page.
export default {
  en: {
    connections: {
      google: {
        title: 'Google account',
        subtitle:
          'Connect Google once and use it everywhere: pipelines reading a spreadsheet or a Drive file reference this connection instead of storing their own credentials.',
        connect: 'Connect Google',
        disconnect: 'Disconnect',
        empty: 'No Google account connected yet.',
        since: 'connected {date}',
        needsApp:
          'Connecting needs this workspace’s own Google app first — set it up in the “Google” card below, then try again.',
        trustNote:
          'Pipelines in this workspace can read the sheets this account can read. Access uses the read-only Sheets scope — plus, for a Drive source, access to the individual files you point a pipeline at, never your whole Drive.',
      },
      names: {
        displayName: 'Name (optional)',
        displayNamePlaceholder: 'the account’s email',
        slug: 'Name in files (optional)',
        slugPlaceholder: 'made from the name',
        slugHint: 'Pipeline files name the connection by this: connection: <name in files>. Lowercase letters, digits and dashes; it cannot be changed later.',
        slugInvalid: 'The name in files may use only lowercase letters, digits and dashes (1 to 63), starting and ending with a letter or digit.',
        slugTaken: 'Another connection already has this name or this name in files. Change one of them, or clear this field to get a free one (also when reconnecting an account that is already connected).',
        slugInFiles: 'How pipeline files name this connection. It cannot be changed.',
        rename: 'Rename',
      },
      removeConfirm: {
        title: 'Disconnect “{name}”?',
        body: 'Pipelines referencing this connection are refused — detach them first; the Console will tell you if any still use it.',
        confirm: 'Disconnect',
      },
      picker: {
        label: 'Google connection',
        connectNew: 'Connect another…',
        keepExisting: 'Keep current credentials',
        detach: 'Detach — remove this pipeline’s credentials',
        detachHint:
          'Saving will leave this pipeline without credentials, so its runs fail until you connect an account again. Do this to free a connection you want to disconnect.',
        hint: 'The pipeline follows this connection: reconnecting or disconnecting it in Integrations applies here too.',
        // Shown when the account's own consent is known not to cover what this
        // source reads — a Sheets sign-in picked for a Drive pipeline.
        missingScope: 'no Google Drive access',
        reconnectForScope:
          'This account was connected without Google Drive access. Reconnect it above to add Drive — the same connection is widened, so every pipeline using it keeps working.',
      },
      toast: {
        connected: 'Google connected as {email}.',
        connectFailed: 'Could not connect Google',
        removed: 'Google connection removed.',
        renamed: 'Connection renamed.',
        renameFailed: 'Could not rename the connection',
        nameTaken: 'Another connection already has this name.',
        removeFailed: 'Could not remove the connection',
        inUse: 'This connection is still used by one or more pipelines. Detach or delete those pipelines first.',
        loadFailed: 'Could not load connections',
        flowUnavailable: 'Google sign-in is not available on this server.',
      },
    },
  },
  cs: {
    connections: {
      google: {
        title: 'Účet Google',
        subtitle:
          'Připojte Google jednou a používejte ho všude: pipeline čtoucí tabulku nebo soubor na Disku na toto připojení odkazují a nemusí ukládat vlastní přihlašovací údaje.',
        connect: 'Připojit Google',
        disconnect: 'Odpojit',
        empty: 'Zatím není připojen žádný účet Google.',
        since: 'připojeno {date}',
        needsApp:
          'Připojení nejdřív vyžaduje vlastní aplikaci Google tohoto workspace — nastavte ji v kartě „Google“ níže a zkuste to znovu.',
        trustNote:
          'Pipeline v tomto workspace mohou číst tabulky, které tento účet vidí. Přístup používá read-only scope pro Sheets — a u zdroje z Disku navíc přístup k jednotlivým souborům, na které pipeline nasměrujete, nikdy k celému Disku.',
      },
      names: {
        displayName: 'Název (nepovinný)',
        displayNamePlaceholder: 'e-mail účtu',
        slug: 'Název v souborech (nepovinný)',
        slugPlaceholder: 'vytvoří se z názvu',
        slugHint: 'Soubory pipeline odkazují na připojení tímto názvem: connection: <název v souborech>. Malá písmena, číslice a pomlčky; později ho nelze změnit.',
        slugInvalid: 'Název v souborech smí obsahovat jen malá písmena, číslice a pomlčky (1 až 63) a musí začínat i končit písmenem nebo číslicí.',
        slugTaken: 'Tento název nebo název v souborech už má jiné připojení. Změňte jeden z nich, nebo toto pole vymažte a dostanete volný (i při opětovném připojení už připojeného účtu).',
        slugInFiles: 'Takto na připojení odkazují soubory pipeline. Nelze ho změnit.',
        rename: 'Přejmenovat',
      },
      removeConfirm: {
        title: 'Odpojit „{name}“?',
        body: 'Pipeline odkazující na toto připojení odpojení zablokují — nejdřív je odpojte; konzole vám řekne, jestli ho nějaká stále používá.',
        confirm: 'Odpojit',
      },
      picker: {
        label: 'Připojení Google',
        connectNew: 'Připojit další…',
        keepExisting: 'Ponechat stávající přihlášení',
        detach: 'Odpojit — odebrat přihlášení této pipeline',
        detachHint:
          'Po uložení zůstane pipeline bez přihlašovacích údajů a její běhy budou selhávat, dokud účet znovu nepřipojíte. Použijte, když chcete uvolnit připojení, které potřebujete odpojit.',
        hint: 'Pipeline toto připojení následuje: opětovné připojení nebo odpojení v Integracích se projeví i zde.',
        missingScope: 'bez přístupu ke Google Disku',
        reconnectForScope:
          'Tento účet byl připojen bez přístupu ke Google Disku. Připojte ho výše znovu a přístup se přidá — rozšíří se stávající připojení, takže všechny pipeline, které ho používají, běží dál.',
      },
      toast: {
        connected: 'Google připojen jako {email}.',
        connectFailed: 'Google se nepodařilo připojit',
        removed: 'Připojení Google odebráno.',
        renamed: 'Připojení přejmenováno.',
        renameFailed: 'Připojení se nepodařilo přejmenovat',
        nameTaken: 'Tento název už má jiné připojení.',
        removeFailed: 'Připojení se nepodařilo odebrat',
        inUse: 'Toto připojení stále používá jedna nebo více pipeline. Nejdřív je odpojte nebo smažte.',
        loadFailed: 'Připojení se nepodařilo načíst',
        flowUnavailable: 'Přihlášení přes Google není na tomto serveru dostupné.',
      },
    },
  },
}
