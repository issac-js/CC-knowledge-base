-- Apply in the existing WorkBuddy project's SQL editor before releasing v2.
-- Additive: keeps the table, rows, RLS and old RPC intact. No data rewrite.
BEGIN;
CREATE OR REPLACE FUNCTION public.e118_save_progress_v2(p_data jsonb, p_expected_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE row_time timestamptz; new_time timestamptz; uid text := auth.uid()::text;
BEGIN
 IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
 IF p_data IS NULL OR jsonb_typeof(p_data) <> 'object' OR jsonb_typeof(p_data->'cards') IS DISTINCT FROM 'object' OR octet_length(p_data::text)>8388608 THEN RAISE EXCEPTION 'Invalid progress'; END IF;
 -- Serialize even the initial insert; concurrent first writers cannot both win.
 PERFORM pg_advisory_xact_lock(hashtextextended(uid, 118));
 SELECT updated_at INTO row_time FROM public.e118_progress WHERE owner_id=uid FOR UPDATE;
 IF FOUND THEN
  IF p_expected_at IS NULL OR row_time IS DISTINCT FROM p_expected_at THEN RAISE EXCEPTION 'Conflict: reload remote progress'; END IF;
  new_time := greatest(clock_timestamp(),row_time+interval '1 microsecond');
  UPDATE public.e118_progress SET data=p_data,updated_at=new_time WHERE owner_id=uid;
 ELSE
  IF p_expected_at IS NOT NULL THEN RAISE EXCEPTION 'Conflict: remote record removed'; END IF;
  new_time:=clock_timestamp();
  INSERT INTO public.e118_progress(owner_id,data,updated_at) VALUES(uid,p_data,new_time);
 END IF;
 RETURN jsonb_build_object('updated_at',new_time);
END; $$;
REVOKE ALL ON FUNCTION public.e118_save_progress_v2(jsonb,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.e118_save_progress_v2(jsonb,timestamptz) TO authenticated;
COMMIT;
