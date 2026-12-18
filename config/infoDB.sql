SELECT `ndx`, `name`, `score`, `created`
FROM `rg_tw_hallOfFame`
ORDER BY `ndx` DESC
LIMIT :limit
