// Prints ISSUES.md as one JSON object per line: {"title", "labels", "body"}. Used by publish.sh.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const text = readFileSync(join(import.meta.dirname, '..', 'ISSUES.md'), 'utf8');
for (const section of text.split(/^## \d+\. /m).slice(1)) {
  const [title, ...rest] = section.split('\n');
  const labels = rest.find((line) => line.startsWith('Labels: '))?.slice('Labels: '.length).replaceAll(', ', ',') ?? '';
  const body = rest.filter((line) => !line.startsWith('Labels: ')).join('\n').trim();
  console.log(JSON.stringify({ title: title.trim(), labels, body }));
}
