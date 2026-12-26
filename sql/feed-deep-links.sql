-- =====================================================================
-- Futurixia: Daily feed cards now open the exact content they describe
-- Run AFTER the Phase 1, Phase 2 and focus-career SQL files. Safe to run again.
--   Continue your roadmap  -> the student's next unfinished step
--   Today's practice       -> the practice task of that step
--   A Day in This Career   -> that section, already open
--   Tip of the day         -> a detail view with a related action
--   All steps finished     -> a completion card that opens the career chooser
-- =====================================================================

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
        'link', '/career/' || v_career.slug || '#next-step', 'cta', 'Continue');
    else
      v_done := true;
      -- Every step is finished: show a completion card instead of sending the student back into the roadmap
      v_cards := v_cards || jsonb_build_object(
        'id', 'roadmap-complete', 'kind', 'complete', 'label', 'Roadmap complete',
        'title', 'You finished ' || v_career.title,
        'body', 'Every step is done. Choose your next career to keep your streak and daily missions going.',
        'meta', '[]'::jsonb, 'link', '/dashboard?choose=1', 'cta', 'Choose my next career');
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
      'link', '/career/' || v_career.slug || '#practice', 'cta', 'Open the practice');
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
          'link', '/career/' || v_pick.slug || '#day-in-career', 'cta', 'Read a day');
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
      'body', v_tip.body, 'topic', v_tip.topic, 'meta', '[]'::jsonb, 'link', null, 'cta', 'Read the full tip',
      'action', case v_tip.topic
        when 'study' then
          case when v_career.slug is not null and v_step.id is not null
               then jsonb_build_object('label', 'Open my next step', 'link', '/career/' || v_career.slug || '#next-step')
               else jsonb_build_object('label', 'Browse careers', 'link', '/careers') end
        when 'career' then jsonb_build_object('label', 'Browse careers', 'link', '/careers')
        when 'planning' then jsonb_build_object('label', 'See my analytics', 'link', '/analytics')
        when 'skill' then jsonb_build_object('label', 'Update my skills', 'link', '/create-profile')
        else null end);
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

revoke execute on function fx_get_feed(text) from public, anon;
grant execute on function fx_get_feed(text) to authenticated;
