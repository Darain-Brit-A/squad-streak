// Builds the app and publishes dist/ to the gh-pages branch.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit' })
const read = (args) => execFileSync('git', args).toString().trim()

run(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit'])
run(process.execPath, ['node_modules/vite/bin/vite.js', 'build'])
writeFileSync('dist/.nojekyll', '')

const git = (...args) => run('git', args, 'dist')
git('init', '-q', '-b', 'gh-pages')
git('config', 'user.name', read(['config', 'user.name']))
git('config', 'user.email', read(['config', 'user.email']))
git('config', 'core.autocrlf', 'false')
git('add', '-A')
git('commit', '-q', '-m', `Deploy ${read(['rev-parse', '--short', 'HEAD'])}`)
git('push', '-f', '-q', read(['remote', 'get-url', 'origin']), 'gh-pages')
console.log('Published. GitHub Pages takes a minute or two to update.')
