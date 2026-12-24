-- Action items were only found under English and Norwegian headings, so a German, Swedish or Danish summary
-- gave none. Forgetting that such a summary was read makes the next start read it again, with the headings
-- of core/summary_words.py. A summary that holds one of the names known before is left alone: its action
-- items were found then, and the person may have deleted some.
DELETE FROM action_item_runs WHERE summary_id IN (
  SELECT id FROM summaries
   WHERE body_markdown NOT LIKE '%action item%'
     AND body_markdown NOT LIKE '%action point%'
     AND body_markdown NOT LIKE '%actions%'
     AND body_markdown NOT LIKE '%tasks%'
     AND body_markdown NOT LIKE '%todo%'
     AND body_markdown NOT LIKE '%to do%'
     AND body_markdown NOT LIKE '%to-do%'
     AND body_markdown NOT LIKE '%next steps%'
     AND body_markdown NOT LIKE '%follow up%'
     AND body_markdown NOT LIKE '%follow-up%'
     AND body_markdown NOT LIKE '%tiltak%'
     AND body_markdown NOT LIKE '%oppgaver%'
     AND body_markdown NOT LIKE '%oppgaveliste%'
     AND body_markdown NOT LIKE '%aksjoner%'
     AND body_markdown NOT LIKE '%aksjonspunkter%'
     AND body_markdown NOT LIKE '%handlingspunkter%'
     AND body_markdown NOT LIKE '%oppf_lging%'
     AND body_markdown NOT LIKE '%neste steg%'
     AND body_markdown NOT LIKE '%gj_rem_l%'
);
