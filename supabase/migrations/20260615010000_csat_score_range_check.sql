-- Fase 76-04 hardening: CHECK de faixa no score do CSAT/NPS.
-- A tabela csat_responses_crmecoup tinha `score INTEGER NOT NULL` SEM CHECK de faixa
-- (só survey_type tinha CHECK). Uma nota fora da faixa (typo: 55 em vez de 5; NPS 50)
-- era inserida e CORROMPIA a média CSAT / o NPS para sempre (e podia virar NaN no display).
-- O frontend (CsatReport) agora valida, mas o CHECK é o backstop autoritativo (à prova
-- de futuros insert paths: automação, API, etc.).
-- Faixas: CSAT 1-5, NPS 0-10. Verificado: 0 linhas fora da faixa em prod antes de aplicar.

ALTER TABLE public.csat_responses_crmecoup DROP CONSTRAINT IF EXISTS csat_score_range;
ALTER TABLE public.csat_responses_crmecoup
  ADD CONSTRAINT csat_score_range CHECK (
    (survey_type = 'csat' AND score BETWEEN 1 AND 5) OR
    (survey_type = 'nps'  AND score BETWEEN 0 AND 10)
  );

COMMENT ON CONSTRAINT csat_score_range ON public.csat_responses_crmecoup IS
  'CSAT 1-5, NPS 0-10. Backstop contra nota fora da faixa que corromperia média/NPS.';
