"""Read verified distribution ZIPs into a new private source-analysis directory.

No game code is executed. Only twine-user-script modules are extracted; source
text, archive paths and extracted files must stay outside a public checkout.
"""
from pathlib import Path
import argparse, hashlib, json, re, zipfile


def sha(data):
    return hashlib.sha256(data).hexdigest()


def no_links(path):
    for item in [*reversed(path.parents), path]:
        if item.is_symlink() or (item.exists() and getattr(item.lstat(), 'st_file_attributes', 0) & 0x400):
            raise ValueError('link-or-reparse-point:' + str(item))


def extract(config_file, output):
    config_file, output = Path(config_file).absolute(), Path(output).absolute()
    no_links(config_file)
    no_links(output)
    config = json.loads(config_file.read_text(encoding='utf-8-sig'))
    versions = config['versions']
    ids = [v['id'] for v in versions]
    if len(set(ids)) != len(ids) or not all(isinstance(v, str) and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,120}', v) for v in ids):
        raise ValueError('unsafe-or-duplicate-version-id')
    if output.exists():
        raise FileExistsError(output)
    # Verify every input before creating the output. Partial extraction remains
    # visible after any subsequent failure; never claim it as a complete index.
    for version in versions:
        archive = (config_file.parent / version['archive']).absolute()
        no_links(archive)
        if sha(archive.read_bytes()) != version['archiveSha256']:
            raise ValueError('archive-integrity-mismatch:' + version['id'])
    output.mkdir()
    index = []
    for version in versions:
        archive = (config_file.parent / version['archive']).resolve()
        with zipfile.ZipFile(archive) as z:
            names = z.namelist()
            if names.count('Degrees of Lewdity.html') != 1:
                raise ValueError('ambiguous-or-missing-game-html')
            raw = z.read('Degrees of Lewdity.html')
        text = raw.decode('utf-8-sig')
        starts = list(re.finditer(r'<script\b[^>]*\bid=["\']twine-user-script["\'][^>]*>', text, re.I))
        if len(starts) != 1:
            raise ValueError('ambiguous-or-missing-user-script')
        start = starts[0].end()
        closing = re.search(r'</script\s*>', text[start:], re.I)
        if not closing:
            raise ValueError('unterminated-user-script')
        script = text[start:start + closing.start()].replace('\r\n', '\n').replace('\r', '\n')
        headers = list(re.finditer(r'/\* twine-user-script #\d+: "(.*?)" \*/', script))
        if not headers:
            raise ValueError('missing-source-module-markers')
        folder = output / version['id']
        folder.mkdir()
        modules, seen = [], set()
        for i, header in enumerate(headers):
            name = re.sub(r'\\+', '/', header[1])
            if not name.endswith('.js'):
                continue
            if name in seen:
                raise ValueError('duplicate-source-module:' + name)
            seen.add(name)
            data = script[header.end():headers[i + 1].start() if i + 1 < len(headers) else len(script)].strip().encode()
            filename = sha(name.encode()) + '.js'
            (folder / filename).write_bytes(data)
            modules.append(dict(sourcePath=name, file=version['id'] + '/' + filename, sha256=sha(data), length=len(data.decode().encode('utf-16-le')) // 2))
        index.append(dict(id=version['id'], archiveSha256=version['archiveSha256'], buildArtifactSha256=sha(raw),
                          userScriptSha256=sha(script.strip().encode()), userScriptLength=len(script.strip().encode('utf-16-le')) // 2, modules=modules))
    result = dict(schemaVersion=1, scope='original user-script only; embedded mod patches excluded; not runtime certification', versions=index)
    (output / 'index.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf8')
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', required=True)
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    result = extract(args.config, args.output)
    print(json.dumps(dict(versions=len(result['versions']), modules=sum(len(v['modules']) for v in result['versions']), certifiedForRuntime=False)))
