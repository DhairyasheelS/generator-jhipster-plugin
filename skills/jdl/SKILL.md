---
name: jdl
description: Write, read or fix JHipster JDL (JHipster Domain Language) for applications, entities, fields, enums, relationships and options, and check it with the generator's own parser. Use whenever a .jdl file is written or edited, or the user describes a data model for a JHipster app.
allowed-tools: Read, Grep, Glob
---

# JHipster JDL

> The helper `jh.mjs` ships with these skills. If a command below still shows an unexpanded `${…}` placeholder, use the helper command given at session start, or `scripts/jh.mjs` two folders above this file.

JDL describes JHipster applications, entities, relationships and deployments in one text file. The generator turns it into code; nothing in the generated code should be the first place a model change is made.

## Check every JDL you write

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/jh.mjs" validate <file>.jdl
```

It runs the generator's own JDL importer in-process (well under a second) and reports syntax errors, undeclared entities, unknown field types, unknown option values and entities that no application lists. Inside a project, entities that already exist in `.jhipster/` count as declared, so a partial JDL that refers to them passes. A hook runs the same check after each write of a `.jdl` file and sends you the errors.

What it does not catch: anything a blueprint changes. Those errors fail at generation; read the first `ERROR!` line.

## Shape of a file

```jdl
application {                 // only to create an app or change its options
  config { baseName shop, packageName com.example.shop, clientFramework angular }
  entities *                  // which entities belong to this app: * or a list
  dto * with mapstruct        // options may sit here, scoped to this app
}

/** Javadoc comments become documentation in the generated code. */
entity Product {
  name String required minlength(2)
  price BigDecimal required min(0)
  status ProductStatus
}

enum ProductStatus { DRAFT, ACTIVE, ARCHIVED }

entity Category { label String required unique }

relationship ManyToOne {
  Product{category(label)} to Category
}

pagination Product with pagination
service Product with serviceClass
```

Full syntax, every field type and validation, relationship forms and options: [references/jdl-reference.md](references/jdl-reference.md). A complete file that validates and generates with JHipster 9.5: [references/example.jdl](references/example.jdl). A gateway with microservices: [references/microservices.md](references/microservices.md).

## Rules that avoid the usual failures

- Entity and enum names in `PascalCase`, field and relationship names in `camelCase`. `validate` reports reserved entity and field names, though a blueprint can add its own rules; a name that is an SQL keyword, such as `Order`, gets a prefixed table name. Prefer specific names: `CustomerOrder` rather than `Order`.
- To link to the built-in user, write `to User with builtInEntity`; never declare `entity User`.
- `required` on a relationship goes inside the braces: `Product{category(label) required} to Category`.
- The `(label)` after a relationship name is the field shown in the UI; it must exist on the other entity.
- An entity declared in a file with an `application` block must be listed by that block's `entities`, or JHipster ignores it. The check warns about this.
- `paginate` is deprecated: write `pagination`.
- Config values must be ones JHipster knows. Check with `jhipster describe --config <name>` (for example `jhipster describe --config prodDatabaseType`); never guess.
- Do not put secrets in JDL. `jhipster export-jdl` copies the app's `jwtSecretKey` into the file; export with `jh.mjs export` instead, which leaves secrets out.

## Then

- New application: the `new-app` skill generates from the file.
- Existing application: the `entities` skill applies the file, regenerating only the entities that changed.
