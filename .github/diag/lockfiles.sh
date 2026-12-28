set -u
cd apps/api
pnpm db:reset:local > /tmp/a.log 2>&1; echo "RESULT reset $?"
q='select count(*) as maps from maps'
pnpm db:script:local "$q"; echo "RESULT script-after-seed $?"
pnpm db:script:local "create table diag_probe (id integer); insert into diag_probe values (1)"; echo "RESULT write-after-seed $?"
pnpm db:migrate:local > /tmp/b.log 2>&1; echo "RESULT migrate-again $?"
pnpm test > /tmp/t.log 2>&1; echo "RESULT test $?"
pnpm db:reset:local > /tmp/a.log 2>&1; echo "RESULT reset-again $?"
