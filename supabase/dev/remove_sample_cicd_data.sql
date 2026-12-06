-- Removes everything created by sample_cicd_data.sql (rows tagged source = 'sample').
delete from public.releases    where source = 'sample';
delete from public.deployments where source = 'sample';
delete from public.pipelines   where name like '[SAMPLE]%';   -- cascades to its runs and stage results
