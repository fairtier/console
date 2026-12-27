export default {
  en: {
    serviceAccounts: {
      title: 'Service accounts',
      intro: 'Machine identities that let tools and pipelines reach your catalog.',
      adminOnly: 'Only an administrator can create, rotate or delete service accounts.',
      newAccount: 'New account',
      form: {
        title: 'New service account',
        name: 'Name',
        namePlaceholder: 'etl-bot',
        role: 'Role',
        warehouse: 'Warehouse',
        create: 'Create account',
        cancel: 'Cancel',
        creating: 'Creating…',
      },
      roles: {
        reader: 'reader',
        writer: 'writer',
        admin: 'admin',
      },
      result: {
        title: 'Account created — copy the secret now',
        warning:
          "This secret is shown once. We can't recover it — if you lose it you'll have to rotate it.",
        activation:
          'On dedicated workspaces the credentials become active within a few minutes (the workspace picks up the new account on its next sync).',
        clientId: 'Client ID',
        clientSecret: 'Client secret',
        dismiss: "I've saved the secret",
        rotatedTitle: 'Secret of "{name}" rotated — copy the new secret now',
        rotatedNote:
          'The old secret no longer works. Tokens already issued with it stay valid until they expire (at most an hour).',
      },
      table: {
        name: 'Name',
        role: 'Role',
        warehouse: 'Warehouse',
        delete: 'Delete account',
        rotate: 'Rotate secret',
        unknownWarehouse: '—',
      },
      empty: 'No service accounts yet. Create one to let your tools reach the catalog.',
      loading: 'Loading service accounts…',
      validation: {
        required: 'Name is required.',
        invalidName:
          'Use lowercase letters, digits and hyphens (at most 63), starting and ending with a letter or digit.',
        duplicate: 'A service account with this name already exists.',
      },
      confirmRotate: {
        title: 'Rotate secret',
        body: 'This replaces the secret of "{name}" with a new one, shown once. The old secret stops working immediately: update every tool that uses it.',
        confirm: 'Rotate secret',
      },
      confirmDelete: {
        title: 'Delete service account',
        body: 'This permanently revokes "{name}" and its credentials. Tools using it will stop working immediately.',
        confirm: 'Delete account',
      },
      toast: {
        created: 'Service account created.',
        deleted: 'Service account deleted.',
        rotated: 'Secret rotated.',
        rotateError: 'Could not rotate the secret. If it was replaced anyway, rotate it again.',
        createError: 'Could not create the service account.',
        deleteError: 'Could not delete the service account.',
        loadError: 'Could not load service accounts.',
      },
    },
  },
  cs: {
    serviceAccounts: {
      title: 'Servisní účty',
      intro: 'Strojové identity, díky kterým nástroje a pipeline dosáhnou na váš katalog.',
      adminOnly: 'Servisní účty může vytvářet, měnit jejich tajný klíč a mazat jen správce.',
      newAccount: 'Nový účet',
      form: {
        title: 'Nový servisní účet',
        name: 'Název',
        namePlaceholder: 'etl-bot',
        role: 'Role',
        warehouse: 'Sklad',
        create: 'Vytvořit účet',
        cancel: 'Zrušit',
        creating: 'Vytvářím…',
      },
      roles: {
        reader: 'reader',
        writer: 'writer',
        admin: 'admin',
      },
      result: {
        title: 'Účet vytvořen — zkopírujte tajný klíč hned teď',
        warning:
          'Tento tajný klíč zobrazujeme pouze jednou. Nelze jej obnovit — pokud jej ztratíte, budete ho muset vyměnit.',
        activation:
          'Na dedikovaných workspace se přihlašovací údaje aktivují během několika minut (workspace nový účet převezme při příští synchronizaci).',
        clientId: 'Client ID',
        clientSecret: 'Client secret',
        dismiss: 'Tajný klíč jsem uložil/a',
        rotatedTitle: 'Tajný klíč účtu „{name}“ vyměněn — zkopírujte nový hned teď',
        rotatedNote:
          'Starý tajný klíč už nefunguje. Tokeny, které s ním už byly vydány, platí až do vypršení (nejvýše hodinu).',
      },
      table: {
        name: 'Název',
        role: 'Role',
        warehouse: 'Sklad',
        delete: 'Smazat účet',
        rotate: 'Vyměnit tajný klíč',
        unknownWarehouse: '—',
      },
      empty: 'Zatím žádné servisní účty. Vytvořte jeden, aby vaše nástroje dosáhly na katalog.',
      loading: 'Načítám servisní účty…',
      validation: {
        required: 'Název je povinný.',
        invalidName:
          'Použijte malá písmena, číslice a pomlčky (nejvýše 63), na začátku a na konci písmeno nebo číslici.',
        duplicate: 'Servisní účet s tímto názvem už existuje.',
      },
      confirmRotate: {
        title: 'Vyměnit tajný klíč',
        body: 'Tajný klíč účtu „{name}“ nahradíte novým, který uvidíte jen jednou. Starý klíč okamžitě přestane fungovat: aktualizujte všechny nástroje, které ho používají.',
        confirm: 'Vyměnit tajný klíč',
      },
      confirmDelete: {
        title: 'Smazat servisní účet',
        body: 'Tímto trvale zrušíte „{name}“ a jeho přihlašovací údaje. Nástroje, které jej používají, okamžitě přestanou fungovat.',
        confirm: 'Smazat účet',
      },
      toast: {
        created: 'Servisní účet vytvořen.',
        deleted: 'Servisní účet smazán.',
        rotated: 'Tajný klíč vyměněn.',
        rotateError: 'Tajný klíč se nepodařilo vyměnit. Pokud byl přesto vyměněn, vyměňte ho znovu.',
        createError: 'Servisní účet se nepodařilo vytvořit.',
        deleteError: 'Servisní účet se nepodařilo smazat.',
        loadError: 'Servisní účty se nepodařilo načíst.',
      },
    },
  },
}
