// Copy shared by the Pipelines, Transformations and Workflows pages: a
// definition and its file in git disagree (refused_blob_sha,
// deletion_pending), and a delete that something still in use refuses.
// Plurals in cs are "one | few | many" (see i18n/index.ts).
export default {
  en: {
    driftUi: {
      badge: {
        refused: 'Git edit refused',
        pending: 'Deletion held',
      },
      refused: {
        title: 'A git edit was refused: {sha}',
        body: 'The last change to {path} in git could not be applied, so the workspace keeps the configuration shown here. Your notifications say why. Fix the file in git and push again, or save it here, which writes this configuration back over the file.',
        link: {
          file: 'Open the file and its history',
          pipeline: 'Edit the pipeline and see its history',
        },
      },
      pending: {
        title: 'File removed in git; deletion held',
        inUse: {
          pipeline: '{path} is gone from git, but the pipeline is kept because it is still used by {dependants}. Remove it there and the deletion goes through on the next sync, or restore the file to keep it.',
          transformation: '{path} is gone from git, but the transformation is kept because it is still used by {dependants}. Remove it there and the deletion goes through on the next sync, or restore the file to keep it.',
        },
        held: '{path} went missing from git together with other definition files, so the deletion is held as a safeguard. Restore the files to keep them, or delete it here to confirm the deletion.',
      },
      uses: {
        workflows: 'workflow {names} | workflows {names}',
        transformations: 'transformation {names} | transformations {names}',
      },
      inUse: {
        title: 'Still in use',
        pipeline: "The pipeline {name} can't be deleted yet: it is still used by {dependants}. Remove it there first.",
        transformation: "The transformation {name} can't be deleted yet: it is still used by {dependants}. Remove it there first.",
        unknown: {
          pipeline: "The pipeline {name} can't be deleted yet: a workflow or a transformation still depends on it. Remove it there first.",
          transformation: "The transformation {name} can't be deleted yet: a workflow still depends on it. Remove it there first.",
        },
        ok: 'OK',
      },
    },
  },
  cs: {
    driftUi: {
      badge: {
        refused: 'Změna z gitu odmítnuta',
        pending: 'Smazání pozdrženo',
      },
      refused: {
        title: 'Změna z gitu byla odmítnuta: {sha}',
        body: 'Poslední změnu souboru {path} v gitu nešlo použít, takže workspace ponechává konfiguraci, kterou vidíte zde. Proč, najdete v oznámeních. Opravte soubor v gitu a znovu ho pushněte, nebo ho uložte zde: tím se tato konfigurace zapíše zpět do souboru.',
        link: {
          file: 'Otevřít soubor a jeho historii',
          pipeline: 'Upravit pipeline a zobrazit historii',
        },
      },
      pending: {
        title: 'Soubor byl z gitu odebrán; smazání je pozdrženo',
        inUse: {
          pipeline: 'Soubor {path} už v gitu není, ale pipeline zůstává, protože na něm závisí {dependants}. Odeberte ho odtamtud a smazání proběhne při další synchronizaci, nebo soubor vraťte a pipeline zůstane.',
          transformation: 'Soubor {path} už v gitu není, ale transformace zůstává, protože na ní závisí {dependants}. Odeberte ji odtamtud a smazání proběhne při další synchronizaci, nebo soubor vraťte a transformace zůstane.',
        },
        held: 'Soubor {path} zmizel z gitu spolu s dalšími definičními soubory, a tak je smazání pro jistotu pozdrženo. Soubory vraťte, pokud je chcete zachovat, nebo smazání potvrďte zde.',
      },
      uses: {
        workflows: 'workflow {names} | workflow {names} | workflow {names}',
        transformations: 'transformace {names} | transformace {names} | transformace {names}',
      },
      inUse: {
        title: 'Stále se používá',
        pipeline: 'Pipeline {name} zatím smazat nejde: závisí na něm {dependants}. Nejdřív ho odtamtud odeberte.',
        transformation: 'Transformaci {name} zatím smazat nejde: závisí na ní {dependants}. Nejdřív ji odtamtud odeberte.',
        unknown: {
          pipeline: 'Pipeline {name} zatím smazat nejde: závisí na něm nějaké workflow nebo transformace. Nejdřív ho odtamtud odeberte.',
          transformation: 'Transformaci {name} zatím smazat nejde: závisí na ní nějaké workflow. Nejdřív ji odtamtud odeberte.',
        },
        ok: 'OK',
      },
    },
  },
}
