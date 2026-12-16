-- Shared test helpers (schema tst)
create schema tst;
create function tst.as_user(uid text, r text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', uid, false); perform set_config('request.jwt.claim.role', r, false); end $$;
-- expect(label, sql, sqlstate-or-message-fragment): statement MUST fail with that.
create function tst.expect_fail(label text, stmt text, frag text) returns void language plpgsql as $$ begin
  begin execute stmt; exception when others then
    if sqlerrm like '%' || frag || '%' or sqlstate = frag then raise warning 'PASS  %', label; return; end if;
    raise exception 'FAIL % : wrong error % (%)', label, sqlerrm, sqlstate; end;
  raise exception 'FAIL % : statement succeeded but should have failed', label; end $$;
create function tst.expect_eq(label text, got text, want text) returns void language plpgsql as $$ begin
  if got is not distinct from want then raise warning 'PASS  %', label; else raise exception 'FAIL % : got % want %', label, got, want; end if; end $$;
create function tst.affected(stmt text) returns text language plpgsql as $$ declare n int; begin execute stmt; get diagnostics n = row_count; return n::text; end $$;
grant usage on schema tst to public;
