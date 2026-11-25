console.log("popup.js loaded successfully!");

document.addEventListener('DOMContentLoaded', ()=> {
    const addCoursesButton = document.getElementById('addCourses');
    const goScheduleBuilderButton = document.getElementById('goScheduleBuidler');
    const title = document.getElementById('title');

    addCoursesButton.addEventListener('click', () => {
        title.textContent = "You clicked the button!"
    });

    goScheduleBuilderButton.addEventListener('click', () => {
        chrome.tabs.create({ url: 'https://sb.cunyfirst.cuny.edu/' });
    });
});