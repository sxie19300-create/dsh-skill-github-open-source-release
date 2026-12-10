<!--
Release body template. Replace {{...}} placeholders, then:
  node gh-api.mjs create-release --repo {{OWNER}}/{{REPO}} --tag {{TAG}} --name "{{TAG}} — {{HEADLINE}}" --body-file this.md
Keep the "Verify" block: it lets a reader confirm the tag points at the commit CI validated.
-->

{{ONE_PARAGRAPH: what this is, who it is for, and the one guarantee that matters most.}}

## Install

```bash
git clone https://github.com/{{OWNER}}/{{REPO}}.git
cd {{REPO}}
{{INSTALL_COMMANDS}}
```

{{ONE_LINE: how to load/enable it, and whether a build step is required.}}

## Highlights

### {{AREA_1}}
- {{POINT}}
- {{POINT}}

### {{AREA_2}}
- {{POINT}}

## Privacy

- {{WHAT_IS_NEVER_WRITTEN}}
- {{HOW_IDENTIFIERS_ARE_HANDLED}}

Full statement: [SECURITY.md](https://github.com/{{OWNER}}/{{REPO}}/blob/main/SECURITY.md).

## Compatibility

| | |
| --- | --- |
| Host / dependency | {{VERSION}} |
| Runtime | {{RUNTIME}} |
| Verified | `{{CHECK_COMMAND}}` clean, `{{TEST_COMMAND}}` → {{N}} passing |

## Verify

This tag points at commit `{{FULL_SHA}}`.

```bash
git ls-remote --tags https://github.com/{{OWNER}}/{{REPO}}.git
```

## Docs

- [README](https://github.com/{{OWNER}}/{{REPO}}#readme)
- [CHANGELOG.md](https://github.com/{{OWNER}}/{{REPO}}/blob/main/CHANGELOG.md) — full {{TAG}} entry
- {{OTHER_DOC_LINKS}}

---

**Not affiliated with {{UPSTREAM}}.** This is an independent community project.
