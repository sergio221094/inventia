CREATE ROLE inventia_owner LOGIN PASSWORD 'owner_local';
CREATE ROLE inventia_app LOGIN PASSWORD 'app_local';
ALTER DATABASE inventia OWNER TO inventia_owner;
GRANT CONNECT ON DATABASE inventia TO inventia_app;