import 'dotenv/config';

import app from './app';

const port = process.env.API_PORT;

app.listen(port, () => {
    console.log(`Process listening on port ${port}`);
});
