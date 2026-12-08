# 🔮 Oneiromancy 🔮

This is not an officially supported Google product. This project is not eligible
for the
[Google Open Source Software Vulnerability Rewards Program](https://bughunters.google.com/open-source-security)
.

This is a standalone Next.js app that heavily utilizes Sleeper's public API. If you are interested in the agentic pipeline that was use to generate this and it's underlying data, check out the short blog post on it!

https://goo.gle/oneiromancy-agents

---

![](https://cdn.pixabay.com/animation/2024/05/30/21/46/21-46-36-607_512.gif)

## What am I looking at?

For my very first fantasy football league, the loser has to retake the [SATs](https://en.wikipedia.org/wiki/SAT) and share their score. Instead of learning the rules of football or studying standardized tests, I turned to the stars to lead me to victory. Oneiromancy is my attempt to use astrology to predict NFL outcomes and win my league.

1) Build an autonomous agent pipeline at work

2) Guide the pipeline to make a fantasy football projection app that looks at my Sleeper league

3) [Backtest astrological signals](https://github.com/google/oneiromancy/blob/main/docs/SLEEPER_POINT_DIFF_ANALYSIS.md) to predict upcoming player performance


#### Edge Static Hosting with CI Deploys

`wrangler.jsonc` configures static edge hosting for `out/` :

- **Static assets only**: `out/` is the asset directory with no server runtime
  code.
- **SPA fallback**: Unmatched routes serve `index.html` (matching `app.yaml` and
  `server.js` ).
- **Security headers**: `public/_headers` sets `X-Content-Type-Options: nosniff`
  on responses.


## Official Sleeper API Reference

- **Documentation**: [https://docs.sleeper.com/](https://docs.sleeper.com/)
- **Base URL**: `https://api.sleeper.app/v1`

### Rate Limiting

Sleeper's API is an unauthenticated read-only JSON service. Sleeper recommends
staying below 1,000 requests per minute per IP address.

The client in `core/lib/sleeper.ts` implements:

- Sliding-window tracking with a 300 requests/minute ceiling during multi-season
  league discovery and background polling.
- A 60-second backoff cooldown triggered when Sleeper returns HTTP 429.
- Immediate cooldown reset when a user triggers a manual sync in settings.

### Implemented Endpoints

- **User Lookup**: `GET /v1/user/<username>` or `GET /v1/user/<user_id>`
  ([docs](https://docs.sleeper.com/#user))
- **User Leagues**: `GET /v1/user/<user_id>/leagues/<sport>/<season>`
  ([docs](https://docs.sleeper.com/#leagues))
- **League Drafts**: `GET /v1/league/<league_id>/drafts`
  ([docs](https://docs.sleeper.com/#drafts))
- **Draft Details & Picks**: `GET /v1/draft/<draft_id>` &
  `GET /v1/draft/<draft_id>/picks` ([docs](https://docs.sleeper.com/#drafts))
- **League Users & Rosters**: `GET /v1/league/<league_id>/users` &
  `GET /v1/league/<league_id>/rosters`
  ([users](https://docs.sleeper.com/#users-in-a-league),
  [rosters](https://docs.sleeper.com/#rosters) )
- **Weekly League Matchups**: `GET /v1/league/<league_id>/matchups/<week>`
  ([docs](https://docs.sleeper.com/#getting-matchups-in-a-league))
- **NFL State & Weekly Projections**: `GET /v1/state/nfl` &
  `GET /v1/projections/nfl/<season>/<week>`
  ([docs](https://docs.sleeper.com/#get-nfl-state))
- **NFL Players Dictionary**: `GET /v1/players/nfl`
  ([docs](https://docs.sleeper.com/#players))

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for Contributor License Agreement (CLA)
details and pull request guidelines.

## License

Licensed under the [Apache License, Version 2.0](LICENSE) .
