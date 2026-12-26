<script lang="ts">
	// Where to reach who runs the app, as a link. In two parts that only meet on the page (a string put together here, the
	// build puts together itself): what collects addresses from a site's files doesn't find it.
	const CONTACT = { name: 'lahnshen', host: 'gmail.com' }
</script>

<a href="mailto:{CONTACT.name}@{CONTACT.host}">{CONTACT.name}@{CONTACT.host}</a>
