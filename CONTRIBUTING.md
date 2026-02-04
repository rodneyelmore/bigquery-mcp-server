# Contributing to MCP BigQuery Server

Thank you for your interest in contributing! This document provides guidelines for contributing to the project.

## Development Setup

1. **Fork and clone the repository**:
```bash
git clone https://github.com/yourorg/mcp-bigquery-server.git
cd mcp-bigquery-server
```

2. **Install dependencies**:
```bash
npm install
```

3. **Set up environment**:
```bash
cp .env.example .env
# Edit .env with your configuration
```

4. **Build and test**:
```bash
npm run build
npm test
```

## Code Standards

### TypeScript

- Use strict TypeScript (`strict: true`)
- Avoid `any` type - use `unknown` and type guards
- Prefer interfaces for public APIs, types for internal use
- Document complex types with JSDoc comments

### Code Style

- Run `npm run lint` before committing
- Run `npm run format` to auto-format code
- Follow existing patterns in the codebase
- Keep functions small and focused (< 50 lines preferred)

### Testing

- Write tests for all new features
- Maintain test coverage > 80%
- Include both unit and integration tests
- Test security boundaries (auth, validation, SQL injection)

### Security

- Never commit secrets or credentials
- Follow OWASP guidelines for input validation
- Add security tests for new endpoints
- Document security implications in PR

## Pull Request Process

1. **Create a feature branch**:
```bash
git checkout -b feature/your-feature-name
```

2. **Make your changes**:
- Follow code standards
- Add tests
- Update documentation

3. **Run checks locally**:
```bash
npm run lint
npm run typecheck
npm test
```

4. **Commit with conventional commits**:
```bash
git commit -m "feat: add new feature"
git commit -m "fix: resolve bug"
git commit -m "docs: update README"
```

5. **Push and create PR**:
```bash
git push origin feature/your-feature-name
```

Then open a PR on GitHub with:
- Clear description of changes
- Link to related issues
- Screenshots/examples if applicable

6. **Address review comments**:
- Make requested changes
- Push updates to the same branch
- Re-request review

## PR Checklist

Before submitting a PR, ensure:

- [ ] Code follows style guidelines (ESLint passes)
- [ ] All tests pass (`npm test`)
- [ ] New code has tests (unit and integration)
- [ ] Documentation is updated (README, EXAMPLES, etc.)
- [ ] Security implications are documented
- [ ] Conventional commit messages used
- [ ] No secrets or credentials committed
- [ ] PR description is clear and complete

## Release Process

Releases are automated via GitHub Actions:

1. Merge to `main` triggers CI/CD
2. Tests run on all PRs
3. Deployments happen after merge
4. Versioning follows semantic versioning

## Questions?

- Open an issue for bugs or feature requests
- Discuss major changes in an issue first
- Join our Slack channel: #mcp-bigquery-server

## License

By contributing, you agree that your contributions will be licensed under the MIT License.
