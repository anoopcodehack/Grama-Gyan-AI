# Contributing to Grama-Gyan AI

Thank you for helping improve offline-first vernacular science education for rural classrooms.

## Branching & Workflow

1. Create a short-lived branch from `main` using a descriptive prefix:
   - `feat/<topic>` for new features
   - `fix/<topic>` for bug fixes
   - `chore/<topic>` for CI, docs, or dependency updates
2. Keep pull requests focused and under ~400 lines when possible.
3. All changes to `main` must pass CI checks (`root-lint-test-build`, `backend-verify`, `frontend-build`, and `docker-validate`) and receive at least one approving code review.

## Local Setup

1. Copy `.env.example` to `.env` and populate required secrets (`AUTH_SECRET` is mandatory in production).
2. Install dependencies:
   - Root: `npm install`
   - Backend: `cd backend && npm install`
   - Frontend: `cd frontend && npm install`
3. Run checks before opening a PR:
   - Typecheck: `npm run lint`
   - Unit tests: `npm test`
   - Backend syntax: `cd backend && npm run lint`
   - Performance benchmark: `npm run benchmark`

## Database Schema Evolution Rules

- Never modify an already-applied migration in `backend/migrations/`.
- Add a new sequentially numbered migration (`003_<description>.js`) exporting `version`, `name`, `up(db)`, and `down(db)`.
- Verify both `npm run migrate:status`, `npm run migrate`, and `npm run migrate:rollback` in `backend/`.

## Code Review Checklist

- **Security**: No hardcoded secrets, API keys, or unvalidated inputs.
- **Error Handling**: Never swallow database or LLM errors silently; log structured context.
- **Curriculum Accuracy**: Verify Marathi/English terminology, textbook citations, and cultural analogies.
- **Tests**: Add or update unit tests in `tests/` for any new behavior or bug fix.
