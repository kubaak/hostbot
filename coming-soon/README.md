# Hostbot coming soon

The standalone Czech holding page for https://hostbot.cz. It has no JavaScript,
external assets, signup form, cookies or API/database dependency. The existing
application remains separate.

## Local preview

From the repository root:

```sh
docker build -t hostbot-coming-soon:local coming-soon
docker run --rm --name hostbot-coming-soon-preview \
  -p 127.0.0.1:8088:8080 --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m \
  --cap-drop ALL --security-opt no-new-privileges hostbot-coming-soon:local
```

Open http://localhost:8088. `GET /healthz` returns `ok`; unknown paths return 404.
Stop the preview with Ctrl+C.

## Publish and deploy

[Build Hostbot coming soon](../.github/workflows/coming-soon.yml) tests the container
on pull requests and publishes `ghcr.io/kubaak/hostbot-coming-soon:sha-<commit>`
after changes reach main, or when manually run on main. The image contains only
these public static files and nginx configuration. Keep it private and provision
a pull credential in the cluster, or explicitly make this static image public.

Deployment is owned by the platform-infra repository's
`deploy-hostbot-coming-soon.yml` workflow. It accepts the published SHA tag and
deploys only the holding page in the `hostomat` namespace. Follow that repository's
Hostbot runbook for registry access, DNS, HTTPS and rollout verification.

The Docker base image is pinned by digest. Update it deliberately and rerun the
container smoke checks before publishing a new version.
