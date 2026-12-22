-- The remembered answer to a new role held the name of somebody else, who may delete their account. It is looked up now when it is needed.
UPDATE tickln.mutations SET body = body #- '{member,name}' #- '{member,color}' WHERE body #> '{member,name}' IS NOT NULL;
