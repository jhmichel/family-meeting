# Family Meeting

A weekly family meeting planner for Mac and iPad. Recurring routines fill in each week, a conflict check flags pickup and ride gaps, and the meeting walks through prayer requests, the week, pickups, a look-ahead and more.

Plain HTML, CSS and JavaScript with no build step. Family data is never stored in this repository: it lives in `data/family-seed.json` on the owner's Mac (git-ignored) and in a private database.

Run locally:

```bash
ruby -run -e httpd . -p 8765
```

Then open http://localhost:8765.
