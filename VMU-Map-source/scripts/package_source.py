from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parent.parent
destination = root / 'artifacts' / 'VMU-Map-source.zip'
destination.parent.mkdir(exist_ok=True)
folders = ['public', 'scripts', 'tests', 'database', 'docs']
files = ['package.json', 'package-lock.json', 'server.mjs', 'start-local.cmd', 'vercel.json', '.gitignore', '.vercelignore', '.env.example']
with ZipFile(destination, 'w', ZIP_DEFLATED) as bundle:
    for folder in folders:
        for path in (root / folder).rglob('*'):
            if path.is_file() and '__pycache__' not in path.parts and not path.is_relative_to(root / 'public' / 'data'):
                bundle.write(path, path.relative_to(root).as_posix())
    for filename in files:
        path = root / filename
        bundle.write(path, filename)
with ZipFile(destination) as bundle:
    names = bundle.namelist()
    assert 'public/admin.html' in names and 'database/schema.sql' in names
    assert not any(name.startswith(('.git/', 'node_modules/', 'dist/', 'local-backup/', 'public/data/', 'data-source/', 'reports/')) or name.endswith('.env.local') for name in names)
print(f'{destination} ({len(names)} files)')
