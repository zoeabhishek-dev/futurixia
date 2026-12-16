-- =====================================================================
-- Futurixia: Focus career and focused daily missions
-- Run AFTER the Phase 1 and Phase 2 SQL files. Safe to run again.
-- Students choose ONE career to work on. Their daily missions follow that career until it is finished.
-- =====================================================================

-- ---------- 1. Schema changes ----------

alter table user_stats add column if not exists focus_career_id uuid references careers(id) on delete set null;
alter table user_stats add column if not exists focus_set_at timestamp with time zone;

alter table mission_templates add column if not exists description_nofocus text;
alter table mission_templates add column if not exists active boolean not null default true;
alter table mission_templates drop constraint if exists mission_templates_kind_check;
alter table mission_templates add constraint mission_templates_kind_check
  check (kind in ('steps', 'new_career', 'reflection', 'report', 'reflection_focus', 'practical_steps'));

create unique index if not exists user_missions_one_per_slot on user_missions (user_id, mission_date, slot);

-- ---------- 2. Mission content ----------
-- "Discover something new" is retired: students should stay on the career they chose.

insert into mission_templates (id, title, description, description_nofocus, kind, target, xp_reward, sort_order, active) values
  ('steps_1',        'Take one step',             'Complete 1 step of {career}.',                                   'Choose your career, then complete 1 step.',            'steps',            1, 20, 1, true),
  ('steps_3',        'Triple progress',           'Complete 3 steps of {career}.',                                  'Choose your career, then complete 3 steps.',           'steps',            3, 40, 2, true),
  ('reflect_focus',  'Walk a day in their shoes', 'Read A Day in {career} and answer the three questions.',         'Choose your career first, then read a day in that career.', 'reflection_focus', 1, 25, 3, true),
  ('practical_step', 'Get hands-on',              'Complete 1 skill, project or experience step of {career}.',      'Choose your career, then complete 1 hands-on step.',   'practical_steps',  1, 25, 4, true),
  ('report',         'See the big picture',       'Open your Personal Career Report.',                              null,                                                    'report',           1, 15, 5, true),
  ('reflect',        'Walk a day in their shoes', 'Answer the reflection questions in A Day in This Career.',       null,                                                    'reflection',       1, 25, 6, true)
on conflict (id) do update set
  title = excluded.title, description = excluded.description, description_nofocus = excluded.description_nofocus,
  kind = excluded.kind, target = excluded.target, xp_reward = excluded.xp_reward, sort_order = excluded.sort_order, active = excluded.active;

update mission_templates set active = false where id = 'new_career';

-- ---------- 3. Helpers (internal) ----------

create or replace function fx_refresh_missions(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from user_missions
   where user_id = p_user and mission_date = fx_today(p_user) and completed_at is null;
  perform fx_assign_missions(p_user);
end;
$$;

-- Today's 3 missions, chosen with fixed rules. Everything follows the focus career.
create or replace function fx_assign_missions(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_today date := fx_today(p_user);
  v_focus uuid;
  v_stage text;
  v_recent integer;
  v_flip boolean;
  v_slot1 text;
  v_reflect_done boolean := false;
  v_practical_left boolean := false;
  v_rest text[] := '{}';
  v_tpls text[];
  i integer;
begin
  if (select count(*) from user_missions where user_id = p_user and mission_date = v_today) >= 3 then
    return;
  end if;

  select focus_career_id into v_focus from user_stats where user_id = p_user;
  select current_stage into v_stage from profiles where id = p_user;

  -- Slot 1: the progress mission. A bigger target if the student was active in the last 3 days.
  select count(*) into v_recent from user_progress where user_id = p_user and completed_at >= now() - interval '3 days';
  v_slot1 := case when v_recent >= 1 then 'steps_3' else 'steps_1' end;
  v_flip := (abs(hashtext(p_user::text || v_today::text)) % 2 = 0);

  if v_focus is not null then
    select exists (
      select 1 from career_day_responses r
       where r.user_id = p_user and r.career_id = v_focus
         and r.interest is not null and r.challenges_feeling is not null and r.next_action is not null
    ) into v_reflect_done;

    select exists (
      select 1 from roadmap_steps rs
       where rs.career_id = v_focus
         and rs.step_type in ('skill', 'project', 'experience')
         and (rs.phase = 'core' or (rs.phase = 'intro' and rs.stage = v_stage))
         and not exists (select 1 from user_progress up where up.user_id = p_user and up.step_id = rs.id)
    ) into v_practical_left;

    if not v_reflect_done then
      -- Slots 2 and 3: first confirm the career fits (a day in the career), then alternate hands-on work and the report
      v_rest := array['reflect_focus'];
      if v_practical_left and not v_flip then
        v_rest := array_append(v_rest, 'practical_step');
      else
        v_rest := array_append(v_rest, 'report');
      end if;
    elsif v_practical_left then
      v_rest := case when v_flip then array['report', 'practical_step'] else array['practical_step', 'report'] end;
    else
      v_rest := array['report'];
    end if;
  else
    -- No career chosen yet: help the student decide
    v_rest := case when v_flip then array['report', 'reflect'] else array['reflect', 'report'] end;
  end if;

  v_tpls := array[v_slot1] || v_rest;
  for i in 1..least(3, array_length(v_tpls, 1)) loop
    insert into user_missions (user_id, mission_date, template_id, slot)
      values (p_user, v_today, v_tpls[i], i)
    on conflict do nothing;
  end loop;
end;
$$;

-- Measures today's progress from real activity in the focus career, completes missions and pays XP once
create or replace function fx_sync_missions(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_today date;
  v_tz text;
  v_focus uuid;
  rec record;
  v_progress integer;
  v_done integer;
  v_total integer;
begin
  perform fx_ensure_stats(p_user);
  perform fx_assign_missions(p_user);
  v_today := fx_today(p_user);
  v_tz := fx_tz(p_user);
  select focus_career_id into v_focus from user_stats where user_id = p_user;

  for rec in
    select um.id, um.completed_at, t.kind, t.target, t.xp_reward
      from user_missions um join mission_templates t on t.id = um.template_id
     where um.user_id = p_user and um.mission_date = v_today
  loop
    if rec.completed_at is not null then
      continue;
    end if;

    v_progress := 0;

    if rec.kind = 'steps' then
      if v_focus is not null then
        select count(*) into v_progress
          from user_progress up join roadmap_steps rs on rs.id = up.step_id
         where up.user_id = p_user and rs.career_id = v_focus
           and (up.completed_at at time zone v_tz)::date = v_today;
      end if;
    elsif rec.kind = 'practical_steps' then
      if v_focus is not null then
        select count(*) into v_progress
          from user_progress up join roadmap_steps rs on rs.id = up.step_id
         where up.user_id = p_user and rs.career_id = v_focus
           and rs.step_type in ('skill', 'project', 'experience')
           and (up.completed_at at time zone v_tz)::date = v_today;
      end if;
    elsif rec.kind = 'reflection_focus' then
      if v_focus is not null then
        select count(*) into v_progress from career_day_responses
         where user_id = p_user and career_id = v_focus and (updated_at at time zone v_tz)::date = v_today
           and interest is not null and challenges_feeling is not null and next_action is not null;
      end if;
    elsif rec.kind = 'reflection' then
      select count(*) into v_progress from career_day_responses
       where user_id = p_user and (updated_at at time zone v_tz)::date = v_today
         and interest is not null and challenges_feeling is not null and next_action is not null;
    elsif rec.kind = 'report' then
      select count(*) into v_progress from activity_events
       where user_id = p_user and kind = 'report_viewed' and event_date = v_today;
    elsif rec.kind = 'new_career' then
      select count(*) into v_progress from activity_events
       where user_id = p_user and kind = 'career_viewed' and event_date = v_today;
    end if;

    v_progress := least(v_progress, rec.target);
    update user_missions
       set progress = v_progress, completed_at = case when v_progress >= rec.target then now() else null end
     where id = rec.id;

    if v_progress >= rec.target then
      perform fx_award_xp(p_user, rec.xp_reward, 'mission', rec.id::text);
      perform fx_touch_streak(p_user);
    end if;
  end loop;

  select count(*) filter (where completed_at is not null), count(*) into v_done, v_total
    from user_missions where user_id = p_user and mission_date = v_today;
  if v_total > 0 and v_done = v_total then
    perform fx_award_xp(p_user, 30, 'daily_all', v_today::text);
  end if;
end;
$$;

-- ---------- 4. Triggers ----------

-- XP for a step as before. If the student has no focus career yet, the career of their first step becomes it.
create or replace function fx_on_step_done() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_career uuid;
begin
  begin
    perform fx_award_xp(new.user_id, 10, 'step', new.step_id::text);
    perform fx_touch_streak(new.user_id);

    select career_id into v_career from roadmap_steps where id = new.step_id;
    if v_career is not null
       and exists (select 1 from user_stats where user_id = new.user_id and focus_career_id is null)
       and not exists (select 1 from roadmap_completions rc where rc.user_id = new.user_id and rc.career_id = v_career) then
      update user_stats set focus_career_id = v_career, focus_set_at = now(), updated_at = now() where user_id = new.user_id;
      perform fx_refresh_missions(new.user_id);
    end if;
  exception when others then
    raise warning 'fx_on_step_done: %', sqlerrm;
  end;
  return new;
end;
$$;

-- Finishing a roadmap pays XP and frees the focus, so the student can choose the next career
create or replace function fx_on_roadmap_done() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform fx_award_xp(new.user_id, 100, 'roadmap', new.career_id::text);
    perform fx_touch_streak(new.user_id);

    update user_stats set focus_career_id = null, focus_set_at = null, updated_at = now()
     where user_id = new.user_id and focus_career_id = new.career_id;
    if found then
      perform fx_refresh_missions(new.user_id);
    end if;
  exception when others then
    raise warning 'fx_on_roadmap_done: %', sqlerrm;
  end;
  return new;
end;
$$;

-- ---------- 5. Functions the website calls ----------

-- Careers the student can still choose (finished ones are left out), with progress on those already started
create or replace function fx_focus_options() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_stage text;
  v_focus uuid;
begin
  if v_user is null then
    raise exception 'Please log in first.';
  end if;

  select current_stage into v_stage from profiles where id = v_user;
  select focus_career_id into v_focus from user_stats where user_id = v_user;

  return coalesce((
    with touched as (
      select rs.career_id, count(*) as done
        from user_progress up join roadmap_steps rs on rs.id = up.step_id
       where up.user_id = v_user and (rs.phase = 'core' or (rs.phase = 'intro' and rs.stage = v_stage))
       group by rs.career_id
    ), totals as (
      select rs.career_id, count(*) as total
        from roadmap_steps rs
       where rs.career_id in (select career_id from touched)
         and (rs.phase = 'core' or (rs.phase = 'intro' and rs.stage = v_stage))
       group by rs.career_id
    )
    select jsonb_agg(jsonb_build_object(
             'id', c.id, 'slug', c.slug, 'title', c.title, 'category', c.category,
             'description', c.short_description,
             'done', coalesce(t.done, 0), 'total', tt.total, 'is_focus', c.id = v_focus
           ) order by (t.done is not null) desc, c.title)
      from careers c
      left join touched t on t.career_id = c.id
      left join totals tt on tt.career_id = c.id
     where not exists (select 1 from roadmap_completions rc where rc.user_id = v_user and rc.career_id = c.id)
  ), '[]'::jsonb);
end;
$$;

-- The student chooses (or changes) the career they are working towards
create or replace function fx_set_focus(p_career uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Please log in first.';
  end if;
  if p_career is null or not exists (select 1 from careers where id = p_career) then
    raise exception 'Unknown career.';
  end if;
  if exists (select 1 from roadmap_completions where user_id = v_user and career_id = p_career) then
    raise exception 'You have already finished this roadmap. Choose another career.';
  end if;

  perform fx_ensure_stats(v_user);
  update user_stats set focus_career_id = p_career, focus_set_at = now(), updated_at = now() where user_id = v_user;
  perform fx_refresh_missions(v_user);
end;
$$;

-- The overview now also returns the focus career and mission details the screen needs
create or replace function fx_get_overview(p_timezone text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_stats user_stats%rowtype;
  v_today date;
  v_new jsonb;
  v_level integer;
  v_streak integer;
  v_focus jsonb := null;
  v_career careers%rowtype;
  v_stage text;
  v_done integer;
  v_total integer;
  v_titles text[] := array['Curious Explorer', 'Path Finder', 'Skill Builder', 'Goal Setter', 'Career Climber', 'Rising Pro', 'Trailblazer', 'Career Champion', 'Legend'];
begin
  if v_user is null then
    raise exception 'Please log in first.';
  end if;

  perform fx_ensure_stats(v_user, p_timezone);

  select * into v_stats from user_stats where user_id = v_user;
  if not v_stats.backfilled then
    perform fx_backfill(v_user);
  end if;

  perform fx_sync_missions(v_user);
  v_new := fx_check_badges(v_user);

  select * into v_stats from user_stats where user_id = v_user;
  v_today := fx_today(v_user);
  v_level := fx_level_from_xp(v_stats.xp);
  v_streak := case when v_stats.last_active_date is not null and v_stats.last_active_date >= v_today - 1 then v_stats.current_streak else 0 end;

  if v_stats.focus_career_id is not null then
    select * into v_career from careers where id = v_stats.focus_career_id;
    select current_stage into v_stage from profiles where id = v_user;
    select count(up.step_id), count(*) into v_done, v_total
      from roadmap_steps rs
      left join user_progress up on up.step_id = rs.id and up.user_id = v_user
     where rs.career_id = v_career.id and (rs.phase = 'core' or (rs.phase = 'intro' and rs.stage = v_stage));
    v_focus := jsonb_build_object(
      'id', v_career.id, 'slug', v_career.slug, 'title', v_career.title, 'category', v_career.category,
      'done', v_done, 'total', v_total);
  end if;

  return jsonb_build_object(
    'stats', jsonb_build_object(
      'user_id', v_user,
      'xp', v_stats.xp,
      'level', v_level,
      'level_title', v_titles[least(v_level, array_length(v_titles, 1))],
      'level_start_xp', fx_xp_for_level(v_level),
      'next_level_xp', fx_xp_for_level(v_level + 1),
      'streak', v_streak,
      'longest_streak', greatest(v_stats.longest_streak, v_streak),
      'active_today', coalesce(v_stats.last_active_date = v_today, false),
      'today', v_today,
      'timezone', v_stats.timezone
    ),
    'focus', v_focus,
    'missions', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id, 'kind', t.kind, 'title', t.title,
               'description', case when v_focus is null and t.description_nofocus is not null
                                   then t.description_nofocus
                                   else replace(t.description, '{career}', coalesce(v_career.title, 'your career')) end,
               'target', t.target, 'progress', um.progress, 'xp', t.xp_reward, 'done', um.completed_at is not null,
               'needs_focus', (v_focus is null and t.kind in ('steps', 'reflection_focus', 'practical_steps'))
             ) order by um.slot)
        from user_missions um join mission_templates t on t.id = um.template_id
       where um.user_id = v_user and um.mission_date = v_today
    ), '[]'::jsonb),
    'badges', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', bd.id, 'name', bd.name, 'description', bd.description, 'icon', bd.icon, 'tier', bd.tier,
               'threshold', bd.threshold, 'value', least(fx_metric(v_user, bd.metric), bd.threshold),
               'xp', bd.xp_reward, 'earned_at', ub.earned_at
             ) order by bd.sort_order)
        from badge_definitions bd
        left join user_badges ub on ub.badge_id = bd.id and ub.user_id = v_user
    ), '[]'::jsonb),
    'new_badges', v_new
  );
end;
$$;

-- ---------- 6. The daily feed follows the focus career too ----------
-- Career ideas are shown only while the student has not chosen a career yet.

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
  v_focus_set boolean := false;
begin
  if v_user is null then
    raise exception 'Please log in first.';
  end if;

  perform fx_ensure_stats(v_user, p_timezone);
  v_today := fx_today(v_user);
  v_day := v_today::text || v_user::text;
  v_plan := fx_effective_plan(v_user);
  v_cats := fx_interest_categories(v_user);

  -- Card 1: continue the focus career (or, without one, the roadmap worked on most recently), or start one
  select focus_career_id into v_active from user_stats where user_id = v_user;
  v_focus_set := v_active is not null;
  if v_active is null then
    select rs.career_id into v_active
      from user_progress up join roadmap_steps rs on rs.id = up.step_id
     where up.user_id = v_user
     order by up.completed_at desc limit 1;
  end if;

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

  -- Card 3: career ideas, shown only while the student has no focus career yet
  if not v_focus_set then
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


-- ---------- 7. Existing students ----------

-- Their most recently used unfinished career becomes their focus career
update user_stats us
   set focus_career_id = (
         select rs.career_id
           from user_progress up join roadmap_steps rs on rs.id = up.step_id
          where up.user_id = us.user_id
            and not exists (select 1 from roadmap_completions rc where rc.user_id = us.user_id and rc.career_id = rs.career_id)
          order by up.completed_at desc
          limit 1),
       focus_set_at = now()
 where us.focus_career_id is null;

-- Today's unfinished missions are rebuilt with the new rules the next time the dashboard opens
delete from user_missions where completed_at is null and mission_date >= current_date - 1;

-- ---------- 8. Permissions ----------

revoke execute on function fx_refresh_missions(uuid) from public, anon, authenticated;
revoke execute on function fx_focus_options(), fx_set_focus(uuid) from public, anon;
grant execute on function fx_focus_options(), fx_set_focus(uuid) to authenticated;
