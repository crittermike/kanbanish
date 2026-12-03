# GitHub Actions & Branch Protection Setup

This project uses GitHub Actions to check pull requests and to validate deployments from the `main` branch.

## Test Workflow

The test workflow (`.github/workflows/test.yml`) runs on pull requests targeting `main` and can also be called by another workflow. It runs two jobs:

- `unit-tests` installs dependencies, runs the linter (`npm run lint`), unit tests (`npm test`), and production build (`npm run build`).
- `e2e-tests` runs browser tests against local Firebase emulators.

The deployment workflow (`.github/workflows/deploy-to-github-pages.yml`) runs on pushes to `main` and can be started manually. It calls the test workflow first; the deployment job runs only for `main`.

## Setting Up Branch Protection Rules

To require the pull-request checks before merging:

1. Go to your GitHub repository
2. Click on "Settings"
3. Click on "Branches" in the left sidebar
4. Under "Branch protection rules", click "Add rule"
5. In "Branch name pattern", enter `main`
6. Check "Require status checks to pass before merging"
7. In the search box, select both `Tests / unit-tests` and `Tests / e2e-tests`.
8. Optionally, check other protections you want:
   - "Require pull request reviews before merging"
   - "Require signed commits"
9. Click "Create" or "Save changes"

After setting up these rules, pull requests cannot be merged into `main` unless both jobs pass.

## Running Tests Locally

- Run tests once: `npm test`
- Run tests in watch mode: `npm run test:watch`
