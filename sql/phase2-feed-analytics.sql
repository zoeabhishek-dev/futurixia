-- =====================================================================
-- Futurixia Phase 2: Daily Learning Feed and Career Progress Analytics
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- It adds new tables and functions and does not change any existing data.
-- Phase 1 must already be installed (this uses its helper functions).
-- =====================================================================

-- ---------- PART 0: FIX for the certificate function ----------
-- The certificate function in the theme update used a column name that does not exist in your steps table
-- (applies_to_stage), so a NEW certificate could not be issued. This puts back the original step rule
-- (phase and stage), keeps the original certificate ID format, and keeps the new subscription-expiry check.
-- Certificates that already exist are not affected.

create or replace function issue_certificate(p_career_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_tier text;
  v_name text;
  v_stage text;
  v_title text;
  v_existing text;
  v_required int;
  v_done int;
  v_id text;
begin
  if v_user is null then
    raise exception 'Please log in first.';
  end if;

  select
    case when subscription_tier = 'pro_max'
          and (subscription_expires_at is null or subscription_expires_at > now())
         then 'pro_max' else 'free' end,
    full_name,
    current_stage
  into v_tier, v_name, v_stage
  from profiles where id = v_user;

  if v_tier is distinct from 'pro_max' then
    raise exception 'Certificates are part of the Pro Max plan.';
  end if;

  select id into v_existing
  from certificates where user_id = v_user and career_id = p_career_id;
  if v_existing is not null then
    return v_existing;
  end if;

  select count(*) into v_required
  from roadmap_steps rs
  where rs.career_id = p_career_id
    and (rs.phase = 'core' or (rs.phase = 'intro' and rs.stage = v_stage));

  select count(*) into v_done
  from roadmap_steps rs
  join user_progress up on up.step_id = rs.id and up.user_id = v_user
  where rs.career_id = p_career_id
    and (rs.phase = 'core' or (rs.phase = 'intro' and rs.stage = v_stage));

  if v_required = 0 or v_done < v_required then
    raise exception 'Complete every step of this roadmap first. You have finished % of % steps.', v_done, v_required;
  end if;

  select title into v_title from careers where id = p_career_id;

  v_id := 'FX-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));

  insert into certificates (id, user_id, career_id, student_name, career_title, total_steps)
  values (v_id, v_user, p_career_id, coalesce(v_name, 'Student'), v_title, v_required);

  return v_id;
end;
$$;

-- ---------- PART 1: Content tables (predefined, read-only for students) ----------

create table if not exists interest_category_map (
  keyword text not null,
  category text not null,
  primary key (keyword, category)
);

create table if not exists feed_tips (
  id integer generated always as identity primary key,
  topic text not null check (topic in ('study', 'career', 'planning', 'skill', 'wellbeing')),
  body text not null unique
);

alter table interest_category_map enable row level security;
alter table feed_tips enable row level security;

drop policy if exists "read interest map" on interest_category_map;
create policy "read interest map" on interest_category_map for select to authenticated using (true);
drop policy if exists "read tips" on feed_tips;
create policy "read tips" on feed_tips for select to authenticated using (true);

revoke all on interest_category_map, feed_tips from anon, authenticated;
grant select on interest_category_map, feed_tips to authenticated;

-- Which career categories an interest word points to. Exact category names always match themselves.
insert into interest_category_map (keyword, category) values
  ('technology', 'Technology'), ('tech', 'Technology'), ('computer', 'Technology'), ('coding', 'Technology'), ('programming', 'Technology'), ('software', 'Technology'),
  ('technology', 'Engineering'),
  ('business', 'Business'), ('entrepreneur', 'Business'), ('finance', 'Business'), ('commerce', 'Business'), ('management', 'Business'), ('marketing', 'Business'),
  ('finance', 'Banking'), ('commerce', 'Banking'), ('banking', 'Banking'), ('business', 'Banking'),
  ('business', 'Retail'), ('business', 'Logistics'),
  ('arts', 'Creative Arts & Media'), ('art', 'Creative Arts & Media'), ('creative', 'Creative Arts & Media'), ('design', 'Creative Arts & Media'), ('media', 'Creative Arts & Media'),
  ('music', 'Creative Arts & Media'), ('film', 'Creative Arts & Media'), ('writing', 'Creative Arts & Media'), ('fashion', 'Creative Arts & Media'),
  ('design', 'Architecture'), ('arts', 'Architecture'), ('architecture', 'Architecture'),
  ('science', 'Science'), ('research', 'Science'), ('science', 'Earth Sciences'), ('science', 'Environment'),
  ('healthcare', 'Healthcare'), ('health', 'Healthcare'), ('medicine', 'Healthcare'), ('medical', 'Healthcare'), ('biology', 'Healthcare'), ('biology', 'Science'),
  ('engineering', 'Engineering'), ('engineering', 'Architecture'), ('engineering', 'Skilled Trades'), ('engineering', 'Aviation'),
  ('law', 'Law'), ('legal', 'Law'), ('justice', 'Law'), ('law', 'Civil Services'), ('law', 'Public Safety'),
  ('government', 'Civil Services'), ('civil', 'Civil Services'), ('public service', 'Civil Services'), ('government', 'Public Safety'), ('defence', 'Public Safety'),
  ('education', 'Education'), ('teaching', 'Education'), ('languages', 'Languages'), ('language', 'Languages'), ('education', 'Languages'),
  ('sports', 'Sports'), ('sport', 'Sports'), ('fitness', 'Sports'),
  ('environment', 'Environment'), ('nature', 'Environment'), ('environment', 'Agriculture'), ('environment', 'Earth Sciences'),
  ('agriculture', 'Agriculture'), ('farming', 'Agriculture'),
  ('aviation', 'Aviation'), ('flying', 'Aviation'), ('travel', 'Aviation'),
  ('hospitality', 'Hospitality'), ('travel', 'Hospitality'), ('tourism', 'Hospitality'), ('food', 'Hospitality'),
  ('social', 'Social Work'), ('community', 'Social Work'), ('helping', 'Social Work'), ('social', 'Education'),
  ('skilled', 'Skilled Trades'), ('trades', 'Skilled Trades'), ('hands-on', 'Skilled Trades'),
  ('logistics', 'Logistics'), ('retail', 'Retail'), ('earth', 'Earth Sciences'), ('public safety', 'Public Safety')
on conflict do nothing;

insert into feed_tips (topic, body) values
  ('study', 'Study in short focused blocks of about 25 minutes, then take a 5-minute break. Short blocks are easier to start and easier to repeat every day.'),
  ('study', 'After you read something, close the page and write down what you remember. Pulling information out of your memory helps it stay longer than re-reading.'),
  ('study', 'Revisit what you learned after 1 day, 1 week and 1 month. Spacing your revision works better than cramming the night before.'),
  ('study', 'Explain a concept to a friend, or even to an empty chair. If you cannot explain it simply, you have found what to study next.'),
  ('study', 'Put your phone in another room for one study block. You will notice how much easier it is to focus.'),
  ('study', 'Use practice questions early, not only at the end. They show you what you still need to learn.'),
  ('study', 'Study the hardest topic when your energy is highest, and keep lighter tasks for later.'),
  ('career', 'Read three real job descriptions for a career you like. The skills that appear in all three are the ones to build first.'),
  ('career', 'Many careers have more than one route in. If one path feels closed, look for another way to reach the same role.'),
  ('career', 'Ask someone who works in a career you like what a normal day looks like and what they wish they had known earlier. Most people are happy to answer.'),
  ('career', 'Your first career choice does not have to be your last. Skills you build now usually carry over to other careers.'),
  ('career', 'Always check eligibility, exam dates and fees on the official website of the institution or exam body. Rules change, and official pages are the source of truth.'),
  ('career', 'What a role does all day often matters more than its title. Try the A Day in This Career section for a career you are curious about.'),
  ('career', 'Interests change as you learn more. Retake the Discovery Quiz every few months and see what is different.'),
  ('career', 'Compare two careers side by side before you decide. Look at the education needed, the skills used and the daily work, not just the title.'),
  ('career', 'Internships, volunteering and job shadowing are real ways to try a career before you commit. Ask whether your school or community offers them.'),
  ('career', 'Scholarships and financial aid exist for many courses. Look for them early, and check each one on its official page.'),
  ('career', 'Careers change as technology changes. Curiosity and the habit of learning matter more than any single tool.'),
  ('planning', 'Write down one goal for this week, not ten. A single clear goal is easier to finish and feels better to complete.'),
  ('planning', 'Break big goals into steps small enough to finish in one sitting. The roadmap steps on Futurixia are built that way.'),
  ('planning', 'Pick a fixed time to study, for example right after dinner. A habit tied to a time needs less willpower than one left to chance.'),
  ('planning', 'At the end of each week, note one thing that went well and one thing to change. Two minutes of review keeps you improving.'),
  ('planning', 'If you miss a day, do not give up. Just do the next small step. Starting again matters more than a perfect streak.'),
  ('planning', 'Work backwards from a goal: what do you need by next year, by next month, by next week? Your next step is the answer to the last question.'),
  ('planning', 'Tell one person about your goal. Having someone to check in with makes it easier to keep going.'),
  ('planning', 'Keep a short not-now list. Writing down side ideas lets you stay focused on your main goal today.'),
  ('skill', 'Pick one skill for the next month and practise it a little every day. Steady practice beats occasional long sessions.'),
  ('skill', 'Make something small with each new skill, such as a short project, a presentation or a drawing. Making something shows what you really understand.'),
  ('skill', 'Keep a simple list of what you have learned and made. It becomes your portfolio and helps when you apply for courses or opportunities.'),
  ('skill', 'Communication matters in almost every career. Practise explaining your ideas clearly in writing and out loud.'),
  ('skill', 'Free learning resources exist for almost every skill. Choose one good source and finish it instead of starting five.'),
  ('skill', 'Learning to search well is a skill. Knowing how to find reliable answers helps in almost every field.'),
  ('wellbeing', 'Sleep helps you remember what you studied. A good night of sleep before an exam is worth more than one more late-night hour.'),
  ('wellbeing', 'Feeling unsure about your future is normal. Taking one small step usually makes the next one clearer.'),
  ('wellbeing', 'Talk to a parent, teacher or counsellor about your plans. A second opinion can show options you had not considered.'),
  ('wellbeing', 'Comparing your progress with other people rarely helps. Compare yourself with where you were last month.')
on conflict (body) do nothing;

-- ---------- PART 2: Helpers (internal) ----------

create or replace function fx_effective_plan(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when subscription_tier in ('pro', 'pro_max')
                 and (subscription_expires_at is null or subscription_expires_at > now())
                then subscription_tier else 'free' end
      from profiles where id = p_user), 'free')
$$;

-- The next step of a career that the student has not finished (intro steps for their stage first, then core steps)
create or replace function fx_next_step(p_user uuid, p_career uuid) returns roadmap_steps
language sql stable security definer set search_path = public as $$
  select rs.*
    from roadmap_steps rs
   where rs.career_id = p_career
     and (rs.phase = 'core' or (rs.phase = 'intro' and rs.stage = (select current_stage from profiles where id = p_user)))
     and not exists (select 1 from user_progress up where up.user_id = p_user and up.step_id = rs.id)
   order by case when rs.phase = 'intro' then 0 else 1 end, rs.step_order
   limit 1
$$;

create or replace function fx_interest_categories(p_user uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct m.category), '{}'::text[])
    from profiles p
   cross join lateral unnest(string_to_array(coalesce(p.interests, ''), ',')) as t(raw)
    join interest_category_map m
      on lower(trim(t.raw)) = m.keyword
      or lower(trim(t.raw)) like '%' || m.keyword || '%'
      or lower(trim(t.raw)) = lower(m.category)
   where p.id = p_user and trim(t.raw) <> ''
$$;

create or replace function fx_clip(p_text text, p_len integer) returns text
language sql immutable as $$
  select case when p_text is null then null
              when char_length(p_text) <= p_len then p_text
              else rtrim(left(p_text, p_len - 1)) || '…' end
$$;

-- ---------- PART 3: The daily learning feed ----------
-- Fixed rules, no AI. Cards change once per day (the student's own day) and are the same all day.

create or replace function fx_get_feed(p_timezone text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_today date;
  v_day text;
  v_plan text;
  v_cats text[];
  v_active uuid;
  v_career careers%rowtype;
  v_step roadmap_steps%rowtype;
  v_pick careers%rowtype;
  v_cards jsonb := '[]'::jsonb;
  v_matched boolean := false;
  v_skill text;
  v_skills text[];
  v_tip feed_tips%rowtype;
  v_res resources%rowtype;
  v_use_day boolean;
  v_added boolean := false;
  v_round integer;
  v_done boolean := false;
begin
  if v_user is null then
    raise exception 'Please log in first.';
  end if;

  perform fx_ensure_stats(v_user, p_timezone);
  v_today := fx_today(v_user);
  v_day := v_today::text || v_user::text;
  v_plan := fx_effective_plan(v_user);
  v_cats := fx_interest_categories(v_user);

  -- Card 1: continue the roadmap the student worked on most recently (or start one)
  select rs.career_id into v_active
    from user_progress up join roadmap_steps rs on rs.id = up.step_id
   where up.user_id = v_user
   order by up.completed_at desc limit 1;

  if v_active is not null then
    select * into v_career from careers where id = v_active;
    v_step := fx_next_step(v_user, v_active);
    if v_step.id is not null then
      v_cards := v_cards || jsonb_build_object(
        'id', 'continue', 'kind', 'continue', 'label', 'Continue your roadmap',
        'title', v_step.title,
        'body', fx_clip(coalesce(v_step.why_it_matters, v_step.description), 170),
        'meta', to_jsonb(array_remove(array[v_career.title, v_step.estimated_time], null)),
        'link', '/career/' || v_career.slug, 'cta', 'Continue');
    else
      v_done := true;
    end if;
  else
    v_cards := v_cards || jsonb_build_object(
      'id', 'start', 'kind', 'continue', 'label', 'Get started',
      'title', 'Start your first roadmap',
      'body', 'Pick a career you are curious about and finish its first step today. One small step is all it takes to begin.',
      'meta', '[]'::jsonb, 'link', '/careers', 'cta', 'Browse careers');
  end if;

  -- Card 2: today's practice task from the current step
  if v_step.id is not null and v_step.practice_task is not null and trim(v_step.practice_task) <> '' then
    v_cards := v_cards || jsonb_build_object(
      'id', 'practice', 'kind', 'practice', 'label', 'Today’s practice',
      'title', 'Try this now',
      'body', fx_clip(v_step.practice_task, 230),
      'meta', to_jsonb(array[v_step.title]),
      'link', '/career/' || v_career.slug, 'cta', 'Open the step');
  end if;

  -- Card 3: a career that matches the student's interests and has not been opened or started yet
  select c.* into v_pick
    from careers c
   where c.id not in (select ref_id from activity_events where user_id = v_user and kind = 'career_viewed' and ref_id is not null)
     and c.id not in (select rs.career_id from user_progress up join roadmap_steps rs on rs.id = up.step_id where up.user_id = v_user)
     and c.category = any (v_cats)
   order by md5(c.id::text || v_day)
   limit 1;
  if v_pick.id is not null then
    v_matched := true;
  else
    select c.* into v_pick
      from careers c
     where c.id not in (select ref_id from activity_events where user_id = v_user and kind = 'career_viewed' and ref_id is not null)
       and c.id not in (select rs.career_id from user_progress up join roadmap_steps rs on rs.id = up.step_id where up.user_id = v_user)
     order by md5(c.id::text || v_day)
     limit 1;
  end if;
  if v_pick.id is not null then
    v_cards := v_cards || jsonb_build_object(
      'id', 'career', 'kind', 'career',
      'label', case when v_matched then 'Matches your interests' else 'Something new to explore' end,
      'title', v_pick.title,
      'body', fx_clip(v_pick.short_description, 170),
      'meta', to_jsonb(array_remove(array[v_pick.category], null)),
      'link', '/career/' || v_pick.slug, 'cta', 'Take a look');
  end if;

  -- Card 4: alternates by day between a reflection reminder and a skill spotlight, and falls back to the other one
  v_use_day := (abs(hashtext(v_day)) % 2 = 0);

  for v_round in 1..2 loop
    exit when v_added;

    if (v_round = 1) = v_use_day then
      select c.* into v_pick
        from activity_events ae join careers c on c.id = ae.ref_id
       where ae.user_id = v_user and ae.kind = 'career_viewed'
         and not exists (
           select 1 from career_day_responses r
            where r.user_id = v_user and r.career_id = c.id
              and r.interest is not null and r.challenges_feeling is not null and r.next_action is not null)
       order by ae.created_at desc
       limit 1;
      if v_pick.id is not null then
        v_cards := v_cards || jsonb_build_object(
          'id', 'day', 'kind', 'day', 'label', 'A Day in This Career',
          'title', 'What is a day as a ' || lower(v_pick.title) || ' really like?',
          'body', 'You opened this career. Read a typical day and answer three quick questions about how it feels to you.',
          'meta', to_jsonb(array_remove(array[v_pick.category], null)),
          'link', '/career/' || v_pick.slug, 'cta', 'Read a day');
        v_added := true;
      end if;
    else
      if v_active is not null and v_career.core_skills is not null then
        v_skills := regexp_split_to_array(trim(v_career.core_skills), '\s*[,;]\s*');
        select s into v_skill
          from unnest(v_skills) as s
         where trim(s) <> ''
           and not exists (select 1 from profiles p where p.id = v_user and lower(coalesce(p.skills, '')) like '%' || lower(trim(s)) || '%')
         order by md5(s || v_day)
         limit 1;
        if v_skill is not null then
          v_cards := v_cards || jsonb_build_object(
            'id', 'skill', 'kind', 'skill', 'label', 'Skill spotlight',
            'title', initcap(trim(v_skill)),
            'body', 'A core skill for ' || v_career.title || '. Practise it a little today, and add it to your profile when you feel comfortable with it.',
            'meta', to_jsonb(array[v_career.title]),
            'link', '/create-profile', 'cta', 'Update my skills');
          v_added := true;
        end if;
      end if;
    end if;
  end loop;

  -- Card 5: a tip of the day
  select * into v_tip from feed_tips order by md5(id::text || v_day) limit 1;
  if v_tip.id is not null then
    v_cards := v_cards || jsonb_build_object(
      'id', 'tip', 'kind', 'tip', 'label', 'Tip of the day',
      'title', case v_tip.topic when 'study' then 'Study smarter' when 'career' then 'Career thinking' when 'planning' then 'Plan it' when 'skill' then 'Build skills' else 'Keep going' end,
      'body', v_tip.body, 'meta', '[]'::jsonb, 'link', null, 'cta', null);
  end if;

  -- Card 6 (Pro and Pro Max): a free resource for the current step
  if v_plan in ('pro', 'pro_max') and v_step.id is not null then
    select r.* into v_res
      from step_resources sr join resources r on r.id = sr.resource_id
     where sr.step_id = v_step.id and coalesce(r.is_free, true)
     order by md5(r.id::text || v_day)
     limit 1;
    if v_res.id is not null then
      v_cards := v_cards || jsonb_build_object(
        'id', 'resource', 'kind', 'resource', 'label', 'Free resource for your step',
        'title', v_res.title,
        'body', 'Recommended for: ' || v_step.title,
        'meta', to_jsonb(array_remove(array[v_res.provider, v_res.type], null)),
        'link', v_res.url, 'cta', 'Open resource', 'external', true);
    end if;
  end if;

  return jsonb_build_object('date', v_today, 'roadmap_complete', v_done, 'cards', v_cards);
end;
$$;

-- ---------- PART 4: Career progress analytics ----------

create or replace function fx_get_analytics(p_timezone text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_tz text;
  v_today date;
  v_stage text;
  v_start30 timestamp with time zone;
  v_daily jsonb;
  v_weekday jsonb;
  v_types jsonb;
  v_careers jsonb;
  v_total integer;
  v_week integer;
  v_prev integer;
  v_28 integer;
  v_active30 integer;
  v_best integer;
  v_stats user_stats%rowtype;
begin
  if v_user is null then
    raise exception 'Please log in first.';
  end if;

  perform fx_ensure_stats(v_user, p_timezone);
  v_tz := fx_tz(v_user);
  v_today := fx_today(v_user);
  select current_stage into v_stage from profiles where id = v_user;
  v_start30 := (v_today - 29)::timestamp at time zone v_tz;

  -- Steps per day, last 30 days
  select jsonb_agg(jsonb_build_object('date', d::date, 'steps', coalesce(c.n, 0)) order by d) into v_daily
    from generate_series(v_today - 29, v_today, interval '1 day') d
    left join (
      select (completed_at at time zone v_tz)::date as day, count(*) as n
        from user_progress
       where user_id = v_user and completed_at >= v_start30
       group by 1
    ) c on c.day = d::date;

  select coalesce(sum(n), 0)::integer, count(*)::integer, coalesce(max(n), 0)::integer into v_28, v_active30, v_best
    from (
      select count(*) as n from user_progress
       where user_id = v_user and completed_at >= v_start30
       group by (completed_at at time zone v_tz)::date
    ) x;

  select count(*)::integer into v_total from user_progress where user_id = v_user;

  select count(*)::integer into v_week from user_progress
   where user_id = v_user and completed_at >= (v_today - 6)::timestamp at time zone v_tz;
  select count(*)::integer into v_prev from user_progress
   where user_id = v_user
     and completed_at >= (v_today - 13)::timestamp at time zone v_tz
     and completed_at < (v_today - 6)::timestamp at time zone v_tz;

  -- Steps by weekday (Monday = 1), last 90 days
  select jsonb_agg(coalesce(c.n, 0) order by g) into v_weekday
    from generate_series(1, 7) g
    left join (
      select extract(isodow from (completed_at at time zone v_tz))::integer as dow, count(*) as n
        from user_progress
       where user_id = v_user and completed_at >= (v_today - 89)::timestamp at time zone v_tz
       group by 1
    ) c on c.dow = g;

  -- What kinds of steps the student has finished
  select coalesce(jsonb_object_agg(t, n), '{}'::jsonb) into v_types
    from (
      select coalesce(rs.step_type, 'other') as t, count(*) as n
        from user_progress up join roadmap_steps rs on rs.id = up.step_id
       where up.user_id = v_user
       group by 1
    ) y;

  -- Progress on each roadmap the student has started
  with touched as (
    select rs.career_id, count(*) as done, max(up.completed_at) as last_at
      from user_progress up join roadmap_steps rs on rs.id = up.step_id
     where up.user_id = v_user
       and (rs.phase = 'core' or (rs.phase = 'intro' and rs.stage = v_stage))
     group by rs.career_id
  ), totals as (
    select rs.career_id, count(*) as total
      from roadmap_steps rs
     where rs.career_id in (select career_id from touched)
       and (rs.phase = 'core' or (rs.phase = 'intro' and rs.stage = v_stage))
     group by rs.career_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'slug', c.slug, 'title', c.title, 'category', c.category,
           'done', least(t.done, tt.total), 'total', tt.total, 'last_activity', t.last_at,
           'completed', exists (select 1 from roadmap_completions rc where rc.user_id = v_user and rc.career_id = c.id)
         ) order by t.last_at desc), '[]'::jsonb) into v_careers
    from touched t
    join totals tt on tt.career_id = t.career_id
    join careers c on c.id = t.career_id;

  select * into v_stats from user_stats where user_id = v_user;

  return jsonb_build_object(
    'today', v_today,
    'timezone', v_tz,
    'totals', jsonb_build_object(
      'steps', v_total, 'this_week', v_week, 'last_week', v_prev, 'last_28_days', v_28,
      'per_week', round(v_28 / 4.0, 1), 'active_days_30', v_active30, 'best_day', v_best,
      'streak', case when v_stats.last_active_date is not null and v_stats.last_active_date >= v_today - 1 then v_stats.current_streak else 0 end,
      'longest_streak', coalesce(v_stats.longest_streak, 0), 'xp', coalesce(v_stats.xp, 0)),
    'daily', coalesce(v_daily, '[]'::jsonb),
    'weekday', coalesce(v_weekday, '[0,0,0,0,0,0,0]'::jsonb),
    'step_types', v_types,
    'careers', v_careers
  );
end;
$$;

-- ---------- PART 5: Permissions ----------

revoke execute on function fx_effective_plan(uuid), fx_next_step(uuid, uuid), fx_interest_categories(uuid), fx_clip(text, integer)
  from public, anon, authenticated;

revoke execute on function fx_get_feed(text), fx_get_analytics(text) from public, anon;
grant execute on function fx_get_feed(text), fx_get_analytics(text) to authenticated;
