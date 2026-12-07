## Summary
<!-- Briefly describe what this PR changes and why. -->

## Type of Change
- [ ] Bug fix
- [ ] New feature
- [ ] Database schema / migration
- [ ] CI/CD or deployment
- [ ] Documentation

## Verification
- [ ] `npm run lint` passes
- [ ] `npm test` passes
- [ ] `cd backend && npm run lint` passes
- [ ] Added/updated unit tests covering the change

## Security & Operations Checklist
- [ ] No hardcoded secrets or credentials added
- [ ] Database/cache/LLM errors are logged and surfaced properly
- [ ] If Mongoose schemas changed, a new versioned migration was added under `backend/migrations/` (never edited an existing applied migration)
- [ ] Updated `.env.example` if new environment variables were introduced
