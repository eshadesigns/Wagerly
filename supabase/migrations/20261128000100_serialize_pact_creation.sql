-- Serialize pact insertion with the goal update in refresh_goal_outcomes.
CREATE OR REPLACE FUNCTION public.guard_active_pact_goal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  target_goal public.goals%ROWTYPE;
BEGIN
  SELECT * INTO target_goal FROM public.goals
  WHERE id = NEW.goal_id AND user_id = auth.uid() AND user_id = NEW.user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'GOAL_NOT_FOUND';
  END IF;
  IF target_goal.status <> 'active' THEN
    RAISE EXCEPTION 'GOAL_CLOSED';
  END IF;

  NEW.deadline := target_goal.deadline;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_active_pact_goal() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_active_pact_goal
BEFORE INSERT ON public.pacts
FOR EACH ROW EXECUTE FUNCTION public.guard_active_pact_goal();
