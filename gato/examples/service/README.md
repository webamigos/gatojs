# Example of a service

A small FastAPI service that GatoJS calls. It turns CSV files with semicolons into CSV files with commas. CI runs it against the TypeScript client, so the two sides cannot drift apart.

Copy these files into your own service:

| File             | What it does                                                                     |
| ---------------- | -------------------------------------------------------------------------------- |
| `gato_auth.py`   | Checks the signature of every request and gives the route the organization       |
| `gato_stream.py` | Runs long work and streams its progress to the job that called                   |
| `gato_files.py`  | Downloads and uploads files through signed links. Needed only if you have files. |

`main.py` shows how to put them together. `gato_stream.py` needs `gato_auth.py`; `gato_files.py` works alone.

If replicas of your service run on several machines, they must share one store of used webhook ids, such as a database server or Redis, because only processes on one machine share the SQLite file in `main.py`.

## Run the tests

You need [uv](https://docs.astral.sh/uv/) and, for the second suite, `npm ci` in the root of the repository. Run both from the root:

```bash
npm run test:python --prefix gato/examples/service   # the Python files alone
npm run test:client --prefix gato/examples/service   # the TypeScript client against the running example
```

`protocol-vectors.json` holds signed requests, each with the expected answer: accepted or refused. A service in another language can use it for its own tests.

## Run the example

```bash
cd gato/examples/service
export REPORTS_SERVICE_SECRET=whsec_ZGV2LW9ubHktc2VydmljZS1zZWNyZXQtY2hhbmdlbWU=
uv run uvicorn main:app --port 8000
```

A browser gets `401`, because it cannot sign its requests.

This folder is not part of the projects that `create-gato-app` makes.
